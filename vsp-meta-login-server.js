const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const net = require('node:net');

const app = express();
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

const pendingStates = new Map();
const connectedSessions = new Map();
let scheduledStore = [];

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
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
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

function findSessionForRequest(body = {}, tenantId = '') {
  if (body.sessionId && connectedSessions.has(body.sessionId)) {
    const s = connectedSessions.get(body.sessionId);
    if (!tenantId || s.tenantId === tenantId) return s;
  }
  for (const candidate of connectedSessions.values()) {
    if (candidate.tenantId === tenantId) {
      return candidate;
    }
  }
  return null;
}

function resolvePageCredentials(body = {}) {
  const requestedPageId = String(body.pageId || '').trim();
  const tenantId = normalizeTenantId(body.tenantId, body.brand);
  const session = findSessionForRequest(body, tenantId);

  if (session && Array.isArray(session.pages) && session.pages.length > 0) {
    const matched = requestedPageId
      ? session.pages.find(p => String(p.id) === requestedPageId)
      : session.pages[0];
    if (matched) {
      return {
        tenantId,
        session,
        matchedPage: matched,
        pageId: String(matched.id),
        pageAccessToken: matched.access_token || body.pageAccessToken || ''
      };
    }
  }

  return {
    tenantId,
    session,
    matchedPage: null,
    pageId: requestedPageId,
    pageAccessToken: String(body.pageAccessToken || '').trim()
  };
}

function validatePublicImageUrl(rawUrl) {
  const cleanUrl = String(rawUrl || '').trim();
  let parsedUrl;
  try {
    parsedUrl = new URL(cleanUrl);
  } catch {
    throw new Error('La URL de la imagen no es válida.');
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const bareHost = hostname.replace(/^\[|\]$/g, '');
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.username ||
    parsedUrl.password ||
    (parsedUrl.port && parsedUrl.port !== '443') ||
    net.isIP(bareHost) ||
    !hostname.includes('.') ||
    hostname.endsWith('.') ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Se requiere una URL HTTPS pública para publicar en Instagram.');
  }

  const allowedHosts = new Set(
    String(process.env.VSP_PUBLIC_IMAGE_HOSTS || '')
      .split(',')
      .map(host => host.trim().toLowerCase())
      .filter(Boolean)
  );

  if (allowedHosts.size > 0 && !allowedHosts.has(hostname)) {
    throw new Error('Dominio de imágenes no autorizado en VSP_PUBLIC_IMAGE_HOSTS.');
  }

  return parsedUrl.href;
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

async function publishToInstagramAccount({ igAccountId, pageAccessToken, caption, imageUrl }) {
  const cleanIgId = String(igAccountId || '').trim();
  const cleanToken = String(pageAccessToken || '').trim();
  const cleanCaption = String(caption || '').trim();
  const safeImageUrl = validatePublicImageUrl(imageUrl);

  if (!cleanIgId || !cleanToken) {
    throw new Error('Falta igAccountId o pageAccessToken para publicar en Instagram.');
  }

  if (typeof fetch !== 'function') {
    return {
      id: `ig_sim_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      containerId: `ig_cont_sim_${Date.now()}`,
      liveMeta: false
    };
  }

  const createEndpoint = `https://graph.facebook.com/${encodeURIComponent(GRAPH_VERSION)}/${encodeURIComponent(cleanIgId)}/media`;
  const createBody = new URLSearchParams();
  createBody.set('image_url', safeImageUrl);
  if (cleanCaption) createBody.set('caption', cleanCaption);
  createBody.set('access_token', cleanToken);

  const createRes = await fetch(createEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: createBody
  });
  const createData = await createRes.json();
  const containerId = String(createData?.id || '').trim();
  if (!createRes.ok || createData?.error || !containerId) {
    throw new Error(createData?.error?.message || `Error ${createRes.status} al crear contenedor de Instagram.`);
  }

  const publishEndpoint = `https://graph.facebook.com/${encodeURIComponent(GRAPH_VERSION)}/${encodeURIComponent(cleanIgId)}/media_publish`;
  const publishBody = new URLSearchParams();
  publishBody.set('creation_id', containerId);
  publishBody.set('access_token', cleanToken);

  const publishRes = await fetch(publishEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: publishBody
  });
  const publishData = await publishRes.json();
  if (!publishRes.ok || publishData?.error || !publishData?.id) {
    throw new Error(publishData?.error?.message || `Error ${publishRes.status} al publicar contenedor en Instagram.`);
  }

  return {
    id: String(publishData.id),
    containerId,
    liveMeta: true
  };
}

// Comunity VSP: opt-in only, preserves legacy routes and production behavior.
if (process.env.COMUNITY_ENABLED === 'true' && process.env.DATABASE_URL) {
  const { registerComunity } = require('./comunity/module');
  registerComunity(app);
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
    'business_management',
    'instagram_basic',
    'instagram_content_publish'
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

app.get('/api/meta/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  const stateParam = String(req.query.state || '').trim();
  const oauthError = String(req.query.error_description || req.query.error || '').trim();

  const stateInfo = pendingStates.get(stateParam) || {
    tenantId: 'default_tenant',
    brand: 'Negocio Meta'
  };
  pendingStates.delete(stateParam);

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

    let pages = [];
    try {
      const pagesRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(userAccessToken)}`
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
      page: firstPage ? {
        id: String(firstPage.id),
        name: String(firstPage.name || ''),
        igAccountId: firstPage.instagram_business_account?.id ?? null,
        igUsername: firstPage.instagram_business_account?.username ?? null
      } : null,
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
    const platform = String(req.body?.platform || 'facebook_page').trim().toLowerCase();
    const { tenantId, matchedPage, pageId, pageAccessToken } = resolvePageCredentials(req.body);

    let metaResult;
    let igAccountId = '';

    if (platform === 'instagram' || platform === 'instagram_business') {
      igAccountId = String(
        matchedPage?.instagram_business_account?.id || req.body?.igAccountId || ''
      ).trim();

      if (!igAccountId) {
        return res.status(400).json({
          ok: false,
          error: 'Cuenta de Instagram no vinculada a la página seleccionada.'
        });
      }

      const imageUrl = String(req.body?.imageUrl || req.body?.mediaUrl || '').trim();
      metaResult = await publishToInstagramAccount({
        igAccountId,
        pageAccessToken,
        caption: message,
        imageUrl
      });
    } else {
      metaResult = await publishToFacebookPage({
        pageId,
        pageAccessToken,
        message,
        link
      });
    }

    const publishedRecord = {
      id: metaResult.id || `pub_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId,
      brand,
      platform,
      title: String(req.body?.title || 'Publicación inmediata').trim(),
      message,
      link,
      pageId,
      igAccountId: igAccountId || null,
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
      platform,
      pageId,
      postId: metaResult.id || null,
      liveMeta: metaResult.liveMeta,
      publishedAt: publishedRecord.publishedAt,
      ...(igAccountId
        ? {
            instagram: {
              containerId: metaResult.containerId || '',
              postId: metaResult.id || null,
              igAccountId
            }
          }
        : {})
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
function videoGuard(req, res, next) {
  if (!videoEnabled()) return res.status(503).json({ error: 'Seedance no habilitado.' });
  next();
}
function pruneJobs() {
  for (const [id, job] of creativeJobs) if (job.expires <= Date.now()) creativeJobs.delete(id);
}

async function byteplusRequest(route, body) {
  const response = await fetch(byteplusBase + route, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + byteplusKey, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(90000)
  });
    if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const code = String(detail.error?.code || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 120);
    throw new Error('BytePlus HTTP ' + response.status + (code ? ' — ' + code : '') + (response.status === 404 ? ' — Verifica acceso al modelo en ModelArk.' : ''));
  }
  return response.json();
}

app.get('/api/byteplus/status', (req, res) => res.json({
  configured: Boolean(byteplusKey),
  enabled: byteplusEnabled(),
  imageModel: byteplusImageModel,
  videoModel: byteplusVideoModel,
  videoEnabled: videoEnabled()
}));

function byteplusGuard(req, res, next) {
  if (!byteplusKey || !byteplusEnabled()) return res.status(503).json({ error: 'Generación BytePlus deshabilitada hasta confirmar presupuesto y cuotas.' });
  next();
}

// Text-only creative director: keep image and animation providers unchanged.
async function optimizeCreativePrompt(input) {
  const instruction = 'Actúa como director creativo publicitario experto. Transforma la solicitud del cliente en un prompt visual profesional, específico y original: sujeto protagonista, composición, iluminación, ambiente, paleta y jerarquía visual. Conserva literalmente marcas, precios, promociones y textos solicitados; no inventes hechos ni agregues texto visible no solicitado. Devuelve únicamente el prompt optimizado, sin explicaciones, en máximo 2000 caracteres.';
  const providers = [];
  if (process.env.VSP_KIMI_CREATIVE === 'true' && process.env.MOONSHOT_API_KEY?.trim()) {
    providers.push(['kimi', () => require('./comunity/kimi').askKimi(instruction, input)]);
  }
  // Gemini fallback is opt-in after its free-tier billing configuration is confirmed.
  if (geminiKey && process.env.GEMINI_TEXT_FREE_TIER_CONFIRMED === 'true') providers.push(['gemini', async () => {
    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash';
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': geminiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: 'user', parts: [{ text: input }] }] }),
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) throw Error('Gemini HTTP ' + response.status);
    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('');
  }]);
  for (const [provider, run] of providers) {
    try {
      const output = await run();
      if (typeof output !== 'string' || !output.trim() || output.trim().length > 2000) throw Error('Respuesta inválida');
      return { provider, prompt: output.trim() };
    } catch (e) { console.warn('Creative optimizer ' + provider + ' failed'); }
  }
  return { provider: 'original', prompt: input };
}

app.post('/api/creative/optimize', authorizeCreative, async (req, res) => {
  const input = String(req.body?.prompt || '').trim();
  if (!input || input.length > 2000) return res.status(400).json({ error: 'Prompt requerido, máximo 2000 caracteres.' });
  const result = await optimizeCreativePrompt(input);
  if (result.provider === 'original') return res.status(503).json({ error: 'Optimizador no disponible' });
  res.json({ ok: true, ...result });
});

app.post('/api/byteplus/flyer', authorizeCreative, byteplusGuard, async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt || prompt.length > 2000) return res.status(400).json({ error: 'Prompt requerido, máximo 2000 caracteres.' });
  try {
    const optimized = await optimizeCreativePrompt(prompt);
    const data = await byteplusRequest('/images/generations', {
      model: byteplusImageModel,
      prompt: 'Crea una pieza publicitaria visual profesional. El protagonista debe ser una representación gráfica realista y reconocible de la escena, producto o sujeto descrito por el usuario, ocupando la mayor parte de la composición. Usa fotografía comercial, iluminación atractiva, composición equilibrada y contraste. Nunca sustituyas el sujeto por letras ni hagas un cartel compuesto únicamente de texto. La descripción de la escena es una instrucción visual, NO es un título que debas imprimir. Solo incorpora textos publicitarios expresamente solicitados, precios exactos y llamada a la acción si se especifica; no imprimas etiquetas como Marca, CTA o Color. No inventes ofertas, nombres ni logotipos. El color indicado es una preferencia de paleta, no un fondo vacío obligatorio. Instrucciones del usuario:\n' + prompt + (optimized.provider === 'original' ? '' : '\nDirección creativa complementaria (la solicitud original prevalece):\n' + optimized.prompt),
      size: '2K',
      response_format: 'url',
      sequential_image_generation: 'disabled',
      stream: false,
      watermark: false
    });
    const url = data.data?.[0]?.url;
    if (!url || !url.startsWith('https://')) throw Error('Sin imagen válida');
    const img = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const mime = (img.headers.get('content-type') || '').split(';')[0];
    if (!img.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) throw Error('Formato de imagen no admitido: ' + mime);
    const bytes = Buffer.from(await img.arrayBuffer());
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw Error('Tamaño de imagen inválido');
    pruneJobs();
    const id = crypto.randomUUID();
    creativeJobs.set(id, { owner: req.creativeSubject, url, expires: Date.now() + 3600000 });
    res.json({ ok: true, id, imageUrl: 'data:' + mime + ';base64,' + bytes.toString('base64') });
  } catch (e) { console.warn('BytePlus flyer:', e.message); res.status(502).json({ error: e.message }); }
});

app.post('/api/byteplus/animate', authorizeCreative, byteplusGuard, videoGuard, async (req, res) => {
  const job = creativeJobs.get(String(req.body?.id || ''));
  if (!job || job.owner !== req.creativeSubject || job.expires < Date.now() || job.task) return res.status(400).json({ error: 'Flyer no disponible o ya enviado a animación.' });
  job.task = 'pending';
  try {
    const data = await byteplusRequest('/contents/generations/tasks', {
      model: byteplusVideoModel,
      content: [
        { type: 'text', text: 'Animate the product and background subtly. Preserve exact typography, prices, logos and composition. No new text.' },
        { type: 'image_url', image_url: { url: job.url }, role: 'first_frame' }
      ],
      duration: 5,
      resolution: '480p',
      ratio: 'adaptive',
      watermark: false,
      generate_audio: false
    });
    if (!data.id) throw Error('Sin identificador de video');
    job.task = data.id;
    res.json({ ok: true, id: req.body.id });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/byteplus/video/:id', authorizeCreative, byteplusGuard, videoGuard, async (req, res) => {
  const job = creativeJobs.get(req.params.id);
  if (!job || job.owner !== req.creativeSubject || !job.task || job.task === 'pending' || job.expires < Date.now()) return res.sendStatus(404);
  try {
    const data = await byteplusRequest('/contents/generations/tasks/' + encodeURIComponent(job.task));
    res.json({ ok: true, status: data.status, videoUrl: data.content?.video_url || null });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.post('/api/generate-creative', authorizeCreative, (req, res) => res.status(410).json({ error: 'Gemini deshabilitado. Usa Seedream.' }));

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
