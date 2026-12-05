const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.get('/panel', (req, res) => res.sendFile(path.join(__dirname, 'vsp-social-panel.html')));
// Reuse existing creator only in STAGE; never serve arbitrary repository files.
if (process.env.VSP_SOCIAL_BRIDGE_ENABLED === 'true') {
  app.get(/^\/creative-stage$/, (_req,res) => res.redirect(302,'/creative-stage/'));
  app.get('/creative-stage/', (_req,res) => res.set('Cache-Control','no-store').sendFile(path.join(__dirname,'index.html')));
  app.get('/creative-stage/app.js', (_req,res) => res.set('Cache-Control','no-store').sendFile(path.join(__dirname,'app.js')));
  app.get('/creative-stage/styles.css', (_req,res) => res.sendFile(path.join(__dirname,'styles.css')));
}
const PORT = Number(process.env.PORT || 4000);

const META_APP_ID = String(process.env.META_APP_ID || '').trim();
const META_APP_SECRET = String(process.env.META_APP_SECRET || '').trim();
const META_REDIRECT_URI = String(
  process.env.META_REDIRECT_URI || `http://localhost:${PORT}/api/meta/callback`
).trim();
const GRAPH_VERSION = String(process.env.META_GRAPH_VERSION || 'v22.0').trim();
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '*').trim();
const { OAuth2Client } = require('google-auth-library');
const googleAuth = new OAuth2Client();
const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const allowedSubjects = new Set((process.env.VSP_ALLOWED_GOOGLE_SUBS || '').split(',').map(s => s.trim()).filter(Boolean));
const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
const imageModel = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
const STORE_PATH = process.env.VSP_STORE_PATH
  ? path.resolve(process.env.VSP_STORE_PATH)
  : path.join(__dirname, 'vsp-store.json');

const {createRemoteVault,mountBridge}=require('./social-bridge');
const {mountMetaWebhook}=require('./meta-webhook');
const bridgeEnabled=process.env.VSP_SOCIAL_BRIDGE_ENABLED==='true';
const bridgeVault=bridgeEnabled?createRemoteVault({url:process.env.VSP_META_VAULT_URL,key:process.env.VSP_META_VAULT_KEY,serviceSecret:process.env.VSP_SOCIAL_BRIDGE_SECRET}):null;
const bridgeSecret=process.env.VSP_SOCIAL_BRIDGE_SECRET||'';
if(bridgeEnabled&&bridgeSecret.length<32)throw Error('Bridge secret missing');
async function bridgeIdentity(token){
 if(typeof token!=='string'||!googleClientId)return null;
 try{const ticket=await googleAuth.verifyIdToken({idToken:token,audience:googleClientId});const sub=ticket.getPayload()?.sub;return sub&&allowedSubjects.has(sub)?sub:null;}catch{return null;}
}
const pendingStates = new Map();
const connectedSessions = new Map();
let scheduledStore = [];

// P06: Meta raw-body verification precedes all JSON parsing.
mountMetaWebhook(app, {
  appSecret: META_APP_SECRET,
  verifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN || '',
  rawParser: express.raw({ type: 'application/json', limit: '256kb' }),
  dispatch: async (payload) => {
    const target = String(process.env.VSP_FLOOT_WEBHOOK_URL || '').trim();
    if (!bridgeEnabled || bridgeSecret.length < 32 || !target)
      throw Error('Durable inbox not configured');
    const url = new URL(target);
    if (url.protocol !== 'https:' ||
        url.hostname !== '7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app' ||
        url.pathname !== '/_api/comunity/meta-webhook' ||
        url.username || url.password || url.search || url.hash)
      throw Error('Invalid stage inbox');
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const signature = crypto.createHmac('sha256', bridgeSecret)
      .update(timestamp + '.' + body).digest('hex');
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {'Content-Type':'application/json','X-VSP-Timestamp':timestamp,
                'X-VSP-Signature':'sha256='+signature},
      body,
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Error('Inbox did not acknowledge');
  }
});

app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  const originHeader = req.get('Origin') || '';
  if (ALLOWED_ORIGIN === '*') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    const allowedList = ALLOWED_ORIGIN.split(',').map(s => s.trim()).filter(Boolean);
    if (allowedList.includes(originHeader)) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
    } else if (allowedList.length > 0) {
      res.setHeader('Access-Control-Allow-Origin', allowedList[0]);
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});

function normalizeTenantId(rawTenantId, fallbackBrand = '') {
  const source = String(rawTenantId || fallbackBrand || 'default').trim().toLowerCase();
  return source.replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'default_tenant';
}

function loadScheduledStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      scheduledStore = [];
      return;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    scheduledStore = Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('No se pudo cargar vsp-store.json:', err.message);
    scheduledStore = [];
  }
}

function saveScheduledStore() {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(scheduledStore, null, 2), 'utf8');
  } catch (err) {
    console.warn('No se pudo guardar vsp-store.json:', err.message);
  }
}

function resolvePageCredentials(body = {}) {
  const requestedPageId = String(body.pageId || '').trim();
  const tenantId = normalizeTenantId(body.tenantId, body.brand);

  let session = body.sessionId ? connectedSessions.get(body.sessionId) : null;
  if (!session) {
    for (const candidate of connectedSessions.values()) {
      if (candidate.tenantId === tenantId) {
        session = candidate;
        break;
      }
    }
  }

  if (session && Array.isArray(session.pages) && session.pages.length > 0) {
    const matched = requestedPageId
      ? session.pages.find(p => String(p.id) === requestedPageId)
      : session.pages[0];
    if (matched) {
      return {
        tenantId,
        pageId: String(matched.id),
        pageAccessToken: matched.access_token || body.pageAccessToken || ''
      };
    }
  }

  return {
    tenantId,
    pageId: requestedPageId,
    pageAccessToken: String(body.pageAccessToken || '').trim()
  };
}

async function publishToFacebookPage({ pageId, pageAccessToken, message, link }) {
  const cleanMessage = String(message || '').trim();
  const cleanLink = String(link || '').trim();

  if (!cleanMessage) {
    throw new Error('El texto de la publicación es obligatorio.');
  }

  if (pageId && pageAccessToken && typeof fetch === 'function') {
    const endpoint = `https://graph.facebook.com/${encodeURIComponent(GRAPH_VERSION)}/${encodeURIComponent(pageId)}/feed`;
    const body = new URLSearchParams();
    body.set('message', cleanMessage);
    body.set('access_token', pageAccessToken);
    if (cleanLink && /^https?:\/\//i.test(cleanLink)) {
      body.set('link', cleanLink);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const data = await response.json();
    if (!response.ok || data?.error) {
      const apiMsg = data?.error?.message || `Error ${response.status} al publicar en Meta Graph API`;
      throw new Error(apiMsg);
    }
    return {
      id: data?.id || data?.post_id || null,
      liveMeta: true
    };
  }

  return {
    id: `sim_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    liveMeta: false
  };
}

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'vsp-congelada-server',
    metaConfigured: Boolean(META_APP_ID && META_APP_SECRET),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/meta/login-url', (req, res) => {
  if (req.query.ping === '1') {
    return res.json({ ok: true, ping: true });
  }

  if (!META_APP_ID) {
    return res.status(400).json({
      ok: false,
      error: 'Falta configurar META_APP_ID en el servidor.'
    });
  }

  const brand = String(req.query.brand || '').trim();
  const tenantId = normalizeTenantId(req.query.tenantId, brand);
  const stateToken = crypto.randomBytes(16).toString('hex');

  pendingStates.set(stateToken, {
    tenantId,
    brand,
    createdAt: Date.now()
  });

  const scopes = [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts',
    'ads_read',
    'business_management'
  ].join(',');

  const authUrl = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  authUrl.searchParams.set('client_id', META_APP_ID);
  authUrl.searchParams.set('redirect_uri', META_REDIRECT_URI);
  authUrl.searchParams.set('scope', scopes);
  authUrl.searchParams.set('state', stateToken);
  authUrl.searchParams.set('response_type', 'code');

  return res.json({
    ok: true,
    tenantId,
    authUrl: authUrl.toString()
  });
});

if(bridgeEnabled){
 // Internal readiness check: no Meta token, no real customer data, no external write.
 app.post('/api/social-bridge/readiness',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!require('./social-bridge').equalSecret(req.get('Authorization'),'Bearer '+bridgeSecret))return res.sendStatus(401);
  try{
   const probe=await bridgeVault.get('0');
   return res.json({authenticated:true,vaultReachable:true,probePresent:probe!==null,metaConfigured:Boolean(META_APP_ID&&META_APP_SECRET)});
  }catch{return res.status(503).json({authenticated:true,vaultReachable:false});}
 });
 app.post('/api/social-bridge/vault-test',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!require('./social-bridge').equalSecret(req.get('Authorization'),'Bearer '+bridgeSecret))return res.sendStatus(401);
  try{
   if(req.body?.op==='write'){
    const marker=crypto.randomBytes(32).toString('hex');
    await bridgeVault.set('0',{kind:'synthetic-vault-test',marker});
    const r=await bridgeVault.get('0');
    if(r?.kind!=='synthetic-vault-test'||r?.marker!==marker)throw Error('Round trip failed');
    return res.json({ok:true,proof:crypto.createHash('sha256').update(marker).digest('hex')});
   }
   if(req.body?.op==='read'){
    const r=await bridgeVault.get('0');
    if(r?.kind!=='synthetic-vault-test'||!/^[a-f0-9]{64}$/.test(r?.marker||''))return res.sendStatus(409);
    return res.json({ok:true,proof:crypto.createHash('sha256').update(r.marker).digest('hex')});
   }
   return res.sendStatus(400);
  }catch{return res.status(503).json({ok:false});}
 });
 app.post('/api/social-bridge/identity',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!require('./social-bridge').equalSecret(req.get('Authorization'),'Bearer '+bridgeSecret))return res.sendStatus(401);
  const subject=await bridgeIdentity(req.body?.identityToken);
  if(!subject||subject==='0'||!/^\d{1,100}$/.test(subject))return res.sendStatus(401);
  return res.json({subject});
 });
 function issueLink(res,subject,tenantId,brand){
  res.set('Cache-Control','no-store');
  if(!META_APP_ID||!META_APP_SECRET||!META_REDIRECT_URI)return res.status(503).json({connected:false,reason:'META_NOT_CONFIGURED'});
  for(const [key,value] of pendingStates)if(Date.now()-value.createdAt>600000)pendingStates.delete(key);
  const state=crypto.randomBytes(32).toString('hex');
  pendingStates.set(state,{subject,tenantId,brand,createdAt:Date.now()});
  const url=new URL('https://www.facebook.com/'+GRAPH_VERSION+'/dialog/oauth');
  const configId=String(process.env.META_CONFIG_ID||'').trim();
  if(!/^\d+$/.test(configId)){pendingStates.delete(state);return res.status(503).json({connected:false,reason:'META_CONFIG_NOT_CONFIGURED'});}
  for(const [k,v] of Object.entries({client_id:META_APP_ID,redirect_uri:META_REDIRECT_URI,config_id:configId,state,response_type:'code'}))url.searchParams.set(k,v);
  return res.json({authUrl:url.toString()});
 }
 app.post('/api/social-bridge/link-url',async(req,res)=>{
  const subject=await bridgeIdentity(req.body?.identityToken);
  if(!subject)return res.sendStatus(401);
  return issueLink(res,subject,'google_'+subject,'VSP SOCIAL');
 });
 app.post('/api/social-bridge/comunity-link', (req,res)=>{
  if(!require('./social-bridge').equalSecret(req.get('Authorization'),'Bearer '+bridgeSecret))return res.sendStatus(401);
  const tenant=req.body?.tenantId;
  if(typeof tenant!=='string'||!/^\d{1,19}$/.test(tenant))return res.sendStatus(400);
  return issueLink(res,'98'+tenant.padStart(40,'0'),'comunity_'+tenant,'VSP SISTEM');
 });
 mountBridge(app,{vault:bridgeVault,verifyIdentity:bridgeIdentity,serviceSecret:bridgeSecret,graph:async(route,token,params)=>{
  const url=new URL('https://graph.facebook.com/'+GRAPH_VERSION+'/'+route);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
  const j=await r.json();if(!r.ok||j.error){const err=new Error('Meta request failed');err.metaCode=Number(j.error?.code)||0;throw err;}return j;
 }});
}
app.get('/api/meta/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  const stateParam = String(req.query.state || '').trim();
  const oauthError = String(req.query.error_description || req.query.error || '').trim();

  const stateInfo = pendingStates.get(stateParam);
  pendingStates.delete(stateParam);
  if(!stateInfo || Date.now()-stateInfo.createdAt>600000)return res.status(400).send('Autorización inválida o caducada.');

  if (oauthError) {
    return res.status(400).send(`Meta Login cancelado o con error: ${oauthError}`);
  }

  if (!code || !META_APP_ID || !META_APP_SECRET) {
    return res.status(400).send('Falta el código de autorización o las credenciales META_APP_ID / META_APP_SECRET en el servidor.');
  }

  try {
    const tokenUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
    tokenUrl.searchParams.set('client_id', META_APP_ID);
    tokenUrl.searchParams.set('client_secret', META_APP_SECRET);
    tokenUrl.searchParams.set('redirect_uri', META_REDIRECT_URI);
    tokenUrl.searchParams.set('code', code);

    const tokenRes = await fetch(tokenUrl.toString());
    const tokenData = await tokenRes.json();
    const userAccessToken = String(tokenData?.access_token || '').trim();

    if (!tokenRes.ok || !userAccessToken) {
      return res.status(400).send('No se pudo obtener el access_token de Meta.');
    }

    if(stateInfo.subject&&bridgeEnabled){
      await bridgeVault.set(stateInfo.subject,{token:userAccessToken,connectedAt:new Date().toISOString(),expiresAt:tokenData.expires_in?Date.now()+Number(tokenData.expires_in)*1000:null});
      return res.send(stateInfo.brand==='VSP SISTEM'?'Conexión guardada. Regresa a Marcas y páginas en VSP SISTEM.':'Conexión guardada en VSP SISTEM. Regresa a VSP SOCIAL.');
    }
    let pages = [];
    try {
      const pagesRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const pagesData = await pagesRes.json();
      if (Array.isArray(pagesData?.data)) {
        pages = pagesData.data;
      }
    } catch {
      pages = [];
    }

    let adAccountId = '';
    try {
      const adsRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/me/adaccounts?fields=id,name,account_id&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const adsData = await adsRes.json();
      if (Array.isArray(adsData?.data) && adsData.data.length > 0) {
        adAccountId = String(adsData.data[0].id || (adsData.data[0].account_id ? `act_${adsData.data[0].account_id}` : ''));
      }
    } catch {
      adAccountId = '';
    }

    const sessionId = crypto.randomBytes(16).toString('hex');
    connectedSessions.set(sessionId, {
      sessionId,
      tenantId: stateInfo.tenantId,
      brand: stateInfo.brand,
      userAccessToken,
      pages,
      adAccountId,
      connectedAt: new Date().toISOString()
    });

    const firstPage = pages[0] || null;
    const safePayload = JSON.stringify({
      type: 'VSP_META_LOGIN_SUCCESS',
      sessionId,
      tenantId: stateInfo.tenantId,
      businessName: stateInfo.brand || (firstPage ? firstPage.name : 'Negocio Meta'),
      page: firstPage ? { id: String(firstPage.id), name: String(firstPage.name || '') } : null,
      adAccountId,
      tokenTail: userAccessToken.slice(-4)
    });

    return res.send(`<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Conexión completada</title></head>
<body style="font-family:sans-serif;padding:24px;text-align:center;">
  <h3>Conexión de Meta completada</h3>
  <p>Ya puedes cerrar esta ventana y volver a VSP Congelada.</p>
  <script>
    (function() {
      const payload = ${safePayload};
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(payload, '*');
      }
      setTimeout(function() { window.close(); }, 900);
    })();
  </script>
</body>
</html>`);
  } catch (err) {
    return res.status(500).send(`Error al completar Meta Login: ${err.message}`);
  }
});

app.post('/api/publish/now', async (req, res) => {
  try {
    const message = String(req.body?.message || req.body?.copy || '').trim();
    const link = String(req.body?.link || '').trim();
    const brand = String(req.body?.brand || 'Negocio Meta').trim();
    const { tenantId, pageId, pageAccessToken } = resolvePageCredentials(req.body);

    const metaResult = await publishToFacebookPage({
      pageId,
      pageAccessToken,
      message,
      link
    });

    const publishedRecord = {
      id: metaResult.id || `pub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId,
      brand,
      platform: String(req.body?.platform || 'facebook_page').trim(),
      title: String(req.body?.title || 'Publicación inmediata').trim(),
      message,
      link,
      pageId,
      pageAccessToken: '',
      scheduledFor: null,
      status: 'published',
      createdAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
      externalPostId: metaResult.id || null,
      lastError: null
    };

    scheduledStore.unshift(publishedRecord);
    saveScheduledStore();

    return res.json({
      ok: true,
      tenantId,
      brand,
      pageId,
      postId: metaResult.id || null,
      liveMeta: metaResult.liveMeta,
      publishedAt: publishedRecord.publishedAt
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.message || 'No se pudo publicar en este momento.'
    });
  }
});

app.post('/api/publish/schedule', (req, res) => {
  try {
    const message = String(req.body?.message || req.body?.copy || '').trim();
    const title = String(req.body?.title || 'Publicación programada').trim();
    const brand = String(req.body?.brand || 'Negocio Meta').trim();
    const platform = String(req.body?.platform || 'facebook_page').trim();
    const link = String(req.body?.link || '').trim();
    const scheduledForRaw = String(req.body?.scheduledFor || '').trim();
    const { tenantId, pageId, pageAccessToken } = resolvePageCredentials(req.body);

    if (!message) {
      return res.status(400).json({ ok: false, error: 'El texto de la publicación es obligatorio.' });
    }

    const scheduledMs = Date.parse(scheduledForRaw);
    if (!scheduledForRaw || Number.isNaN(scheduledMs)) {
      return res.status(400).json({ ok: false, error: 'Indica una fecha y hora válida para programar.' });
    }

    const item = {
      id: `srv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId,
      brand,
      platform,
      title,
      message,
      link,
      pageId,
      pageAccessToken,
      scheduledFor: new Date(scheduledMs).toISOString(),
      status: 'scheduled',
      createdAt: new Date().toISOString(),
      publishedAt: null,
      externalPostId: null,
      lastError: null
    };

    scheduledStore.unshift(item);
    saveScheduledStore();

    return res.status(201).json({
      ok: true,
      item: {
        id: item.id,
        tenantId: item.tenantId,
        brand: item.brand,
        platform: item.platform,
        title: item.title,
        scheduledFor: item.scheduledFor,
        status: item.status
      }
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'No se pudo guardar la programación.'
    });
  }
});

app.get('/api/publish/schedule', (req, res) => {
  const brand = typeof req.query.brand === 'string' ? req.query.brand.trim().toLowerCase() : '';
  const tenantIdParam = typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : '';
  const normalizedTenant = tenantIdParam ? normalizeTenantId(tenantIdParam, '') : '';

  const items = scheduledStore
    .filter(entry => {
      if (normalizedTenant && normalizedTenant !== 'default_tenant' && entry.tenantId && entry.tenantId !== normalizedTenant) {
        return false;
      }
      if (brand && String(entry.brand || '').toLowerCase() !== brand) {
        return false;
      }
      return true;
    })
    .map(({ pageAccessToken, ...safeEntry }) => safeEntry);

  return res.json({ ok: true, items });
});

app.get('/api/creative-login', (req, res) => {
  res.json({ clientId: googleClientId });
});

async function authorizeCreative(req, res, next) {
  const token = /^Bearer ([^ ]+)$/i.exec(req.get('Authorization') || '')?.[1];
  if (!token) return res.status(401).json({ error: 'Inicia sesión con Google.' });
  if (!googleClientId) return res.status(503).json({ error: 'Falta configurar el acceso a creación.' });
  try {
    const ticket = await googleAuth.verifyIdToken({ idToken: token, audience: googleClientId });
    const subject = ticket.getPayload()?.sub;
    if (!subject) return res.status(401).json({ error: 'Google no confirmó la identidad.' });
    req.creativeSubject = subject;
    if (!allowedSubjects.has(subject)) {
      return res.set('Cache-Control', 'no-store').status(403).json({
        error: `Cuenta pendiente de autorización. Tu ID de usuario de Google es ${subject}.`
      });
    }
  } catch {
    return res.status(401).json({ error: 'Vuelve a iniciar sesión con Google.' });
  }
  return next();
}


const byteplusKey = (process.env.BYTEPLUS_API_KEY || '').trim();
const byteplusBase = 'https://ark.ap-southeast.bytepluses.com/api/v3';
const byteplusImageModel = process.env.BYTEPLUS_IMAGE_MODEL || 'seedream-5-0-260128';
const byteplusVideoModel = process.env.BYTEPLUS_VIDEO_MODEL || 'seedance-1-5-pro-251215';
const byteplusEnabled = () => process.env.BYTEPLUS_GENERATION_ENABLED === 'true';
const creativeJobs = new Map();
const videoEnabled = () => process.env.BYTEPLUS_VIDEO_ENABLED === 'true';
function videoGuard(req,res,next) {
  if (!videoEnabled()) return res.status(503).json({error:'Seedance no habilitado.'});
  next();
}
function pruneJobs() {
  for (const [id,job] of creativeJobs) if(job.expires <= Date.now()) creativeJobs.delete(id);
}

async function byteplusRequest(route, body) {
  const response = await fetch(byteplusBase + route, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + byteplusKey, 'Content-Type': 'application/json' },
    ...(body ? {body: JSON.stringify(body)} : {}),
    signal: AbortSignal.timeout(90000)
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const code = String(detail.error?.code || '').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,120);
    throw new Error('BytePlus HTTP ' + response.status + (code ? ' — ' + code : '') + (response.status === 404 ? ' — Verifica acceso al modelo en ModelArk.' : ''));
  }
  return response.json();
}
app.get('/api/byteplus/status', (req,res) => res.json({
  configured: Boolean(byteplusKey), enabled: byteplusEnabled(),
  imageModel: byteplusImageModel, videoModel: byteplusVideoModel, videoEnabled: videoEnabled()
}));
function byteplusGuard(req,res,next) {
  if (!byteplusKey || !byteplusEnabled()) return res.status(503).json({error:'Generación BytePlus deshabilitada hasta confirmar presupuesto y cuotas.'});
  next();
}
app.post('/api/byteplus/flyer', authorizeCreative, byteplusGuard, async (req,res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt || prompt.length > 2000) return res.status(400).json({error:'Prompt requerido, máximo 2000 caracteres.'});
  try {
    const data = await byteplusRequest('/images/generations', {
      model: byteplusImageModel, prompt: 'Crea una pieza publicitaria visual profesional. El protagonista debe ser una representación gráfica realista y reconocible de la escena, producto o sujeto descrito por el usuario, ocupando la mayor parte de la composición. Usa fotografía comercial, iluminación atractiva, composición equilibrada y contraste. Nunca sustituyas el sujeto por letras ni hagas un cartel compuesto únicamente de texto. La descripción de la escena es una instrucción visual, NO es un título que debas imprimir. Solo incorpora textos publicitarios expresamente solicitados, precios exactos y llamada a la acción si se especifica; no imprimas etiquetas como Marca, CTA o Color. No inventes ofertas, nombres ni logotipos. El color indicado es una preferencia de paleta, no un fondo vacío obligatorio. Instrucciones del usuario:\n' + prompt,
      size:'2K', response_format:'url', sequential_image_generation:'disabled', stream:false, watermark:false
    });
    const url = data.data?.[0]?.url;
    if (!url || !url.startsWith('https://')) throw Error('Sin imagen válida');
    const img = await fetch(url,{signal:AbortSignal.timeout(30000)});
    const mime = (img.headers.get('content-type')||'').split(';')[0];
    if (!img.ok || !['image/png','image/jpeg','image/webp'].includes(mime)) throw Error('Formato de imagen no admitido: '+mime);
    const bytes = Buffer.from(await img.arrayBuffer());
    if (!bytes.length || bytes.length > 20*1024*1024) throw Error('Tamaño de imagen inválido');
    pruneJobs();
    const id = crypto.randomUUID();
    creativeJobs.set(id,{owner:req.creativeSubject,url,expires:Date.now()+3600000});
    res.json({ok:true,id,imageUrl:'data:'+mime+';base64,'+bytes.toString('base64')});
  } catch(e) {console.warn('BytePlus flyer:',e.message);res.status(502).json({error:e.message});}
});
app.post('/api/byteplus/animate', authorizeCreative, byteplusGuard, videoGuard, async (req,res) => {
  const job = creativeJobs.get(String(req.body?.id || ''));
  if (!job || job.owner !== req.creativeSubject || job.expires < Date.now() || job.task) return res.status(400).json({error:'Flyer no disponible o ya enviado a animación.'});
  job.task = 'pending';
  try {
    const data = await byteplusRequest('/contents/generations/tasks',{
      model:byteplusVideoModel, content:[{type:'text',text:'Animate the product and background subtly. Preserve exact typography, prices, logos and composition. No new text.'},{type:'image_url',image_url:{url:job.url},role:'first_frame'}],
      duration:5,resolution:'480p',ratio:'adaptive',watermark:false,generate_audio:false
    });
    if (!data.id) throw Error('Sin identificador de video');
    job.task=data.id;
    res.json({ok:true,id:req.body.id});
  } catch(e){res.status(502).json({error:e.message});}
});
app.get('/api/byteplus/video/:id', authorizeCreative, byteplusGuard, videoGuard, async(req,res)=>{
  const job=creativeJobs.get(req.params.id);
  if(!job || job.owner!==req.creativeSubject || !job.task || job.task==='pending' || job.expires<Date.now()) return res.sendStatus(404);
  try {
    const data=await byteplusRequest('/contents/generations/tasks/'+encodeURIComponent(job.task));
    res.json({ok:true,status:data.status,videoUrl:data.content?.video_url || null});
  } catch(e){res.status(502).json({error:e.message});}
});

const {createGeminiCreativeHandler}=require('./gemini-creative');
app.post('/api/generate-creative', authorizeCreative, createGeminiCreativeHandler());

async function processDueScheduledPosts() {
  const now = Date.now();
  let changed = false;

  for (const item of scheduledStore) {
    if (item.status !== 'scheduled') continue;
    const dueMs = Date.parse(item.scheduledFor);
    if (Number.isNaN(dueMs) || dueMs > now) continue;

    item.status = 'processing';
    changed = true;

    try {
      const result = await publishToFacebookPage({
        pageId: item.pageId,
        pageAccessToken: item.pageAccessToken,
        message: item.message,
        link: item.link
      });
      item.status = 'published';
      item.publishedAt = new Date().toISOString();
      item.externalPostId = result.id || null;
      item.lastError = null;
    } catch (err) {
      item.status = 'failed';
      item.lastError = err.message || 'Error al enviar publicación programada.';
    }
  }

  if (changed) {
    saveScheduledStore();
  }
}

loadScheduledStore();

setInterval(() => {
  processDueScheduledPosts().catch(err => {
    console.warn('Error en ciclo de publicaciones programadas:', err.message);
  });
}, 25000);

app.listen(PORT, () => {
  console.log(`Servidor VSP Congelada escuchando en http://localhost:${PORT}`);
});
