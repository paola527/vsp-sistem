const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createComunityStageRouter } = require('./vsp-comunity-stage-router');
const { createGeminiAgentStageRouter } = require('./vsp-gemini-agent-stage');

function createSharedSessionRegistry() {
  const sessions = new Map();

  function extractToken(req) {
    return (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  }

  function issueSession(tenantId, role = 'tenant') {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { tenantId, role, createdAt: Date.now() });
    return token;
  }

  function revokeSession(req) {
    const token = typeof req === 'string' ? req : extractToken(req);
    if (token) sessions.delete(token);
  }

  function requireAuth(req, res, next) {
    const token = extractToken(req);
    const session = token ? sessions.get(token) : null;
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Sesión requerida o token inválido en STAGE.' });
    }
    req.vspToken = token;
    req.vspSession = session;
    return next();
  }

  function requireTenantAccess(req, res, next) {
    const targetTenant = req.params.tenantId;
    if (!req.vspSession) {
      return res.status(401).json({ ok: false, error: 'Sesión no iniciada.' });
    }
    if (req.vspSession.role === 'super_admin' || req.vspSession.tenantId === targetTenant) {
      return next();
    }
    return res.status(403).json({ ok: false, error: 'Acceso denegado a los datos de otro negocio.' });
  }

  return { sessions, extractToken, issueSession, revokeSession, requireAuth, requireTenantAccess };
}

function renderMp4Buffer({ prompt, aspectRatio }) {
  return new Promise((resolve, reject) => {
    const dims = aspectRatio === '9:16' ? '720x1280' : aspectRatio === '4:5' ? '1080x1350' : '1080x1080';
    const safeLabel = String(prompt || 'VSP SISTEM').replace(/[^a-zA-Z0-9 áéíóúÁÉÍÓÚñÑ.,-]/g, '').slice(0, 55);
    const tmpFile = path.join(os.tmpdir(), `vsp_5s_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.mp4`);
    const args = [
      '-y', '-f', 'lavfi',
      '-i', `color=c=0x234c46:s=${dims}:d=5:r=24`,
      '-vf', `drawtext=text='${safeLabel}':fontcolor=white:fontsize=34:x=(w-text_w)/2:y=(h-text_h)/2`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      tmpFile
    ];
    execFile('ffmpeg', args, { timeout: 25000 }, (err) => {
      if (err) {
        fs.unlink(tmpFile, () => {});
        return reject(err);
      }
      fs.readFile(tmpFile, (readErr, buf) => {
        fs.unlink(tmpFile, () => {});
        if (readErr || !buf || !buf.length) return reject(readErr || new Error('MP4 vacío.'));
        return resolve(buf);
      });
    });
  });
}


function attachFlootAuth(app, auth) {
  const origins = {
    qa: 'https://6d07ca3a-9bee-490b-9f3a-74384856a775.sandbox.floot.app',
    comunity: 'https://7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app'
  };
  async function call(source, body) {
    const secret = process.env.VSP_SOCIAL_BRIDGE_SECRET || '';
    if (secret.length < 32) return {status:503,data:{ok:false}};
    try {
      const r = await fetch(origins[source] + '/_api/comunity/stage-auth', {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','x-vsp-stage-secret':secret},body:JSON.stringify(body)
      });
      return {status:r.status,data:await r.json()};
    } catch { return {status:502,data:{ok:false}}; }
  }
  const trace = (stage, status, code) => console.info(JSON.stringify({event:'vsp_auth_stage',stage,status,code}));
  const stageFail = (res,status,stage,code) => {
    trace(stage,status,code);
    return res.status(status).set('Cache-Control','no-store').json({ok:false,stage,code,error:stage+' · '+code+' (HTTP '+status+')'});
  };
  const fail = (res,status) => res.status(status).json({ok:false,error:status===401?'Sesión o credenciales inválidas.':status===403?'Acceso denegado a otro negocio.':'Autenticación STAGE no disponible.'});
  // The browser receives only an HttpOnly, Secure cookie scoped to this STAGE API.
  // Floot remains the JWT signature authority; STAGE never guesses or copies JWT_SECRET.
  const COOKIE_NAME = 'vsp_stage_session';
  const cookieOptions = { httpOnly:true, secure:true, sameSite:'lax', path:'/api/comunity' };
  const getToken = req => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    return m ? m[1].trim() : '';
  };
  const parseValue = raw => {
    const m = /^(qa|comunity)\.(floot_built_app_session=[A-Za-z0-9_.-]+)$/.exec(raw || '');
    return m ? {source:m[1],session:m[2]} : null;
  };
  const parseBearer = req => parseValue(getToken(req));
  const parseCookie = req => {
    const entry = String(req.headers.cookie || '').split(';').map(s=>s.trim())
      .find(s=>s.startsWith(COOKIE_NAME+'='));
    if(!entry) return null;
    try {return parseValue(decodeURIComponent(entry.slice(COOKIE_NAME.length+1)));}
    catch {return null;}
  };
  const parse = req => req.vspBearerOnly ? parseBearer(req) : parseCookie(req) || parseBearer(req);
  const setCookie = (res, p) => res.cookie(COOKIE_NAME,p.source+'.'+p.session,{
    ...cookieOptions,maxAge:24*60*60*1000
  });
  const clearCookie = res => res.clearCookie(COOKIE_NAME,cookieOptions);
  async function authenticate(req,res,next) {
    const p = parse(req);
    if (!p) return stageFail(res,401,'session_transfer','SESSION_MISSING_OR_INVALID_FORMAT');
    trace('session_transfer',200,'TOKEN_FORMAT_ACCEPTED');
    const r = await call(p.source,{operation:'overview',session:p.session});
    if (r.status===401) {
      if (!req.vspBearerOnly) clearCookie(res);
      return stageFail(res,401,'jwt_verification','UPSTREAM_SESSION_REJECTED');
    }
    if (r.status!==200 || r.data.ok!==true || !Array.isArray(r.data.tenants)) return stageFail(res,502,'membership_lookup','UPSTREAM_'+r.status+'_OR_INVALID_RESPONSE');
    trace('jwt_verification',200,'SESSION_ACCEPTED');
    trace('membership_lookup',200,'MEMBERSHIPS_LOADED');
    req.vspSession={tenantId:null,role:'tenant',source:p.source,tenants:r.data.tenants};
    req.vspToken=getToken(req);
    next();
  }
  function access(req,res,next) {
    const t=req.vspSession?.tenants?.find(x=>String(x.id)===String(req.params.tenantId));
    if (!t) return stageFail(res,403,'membership_lookup','TENANT_NOT_AUTHORIZED');
    req.vspSession.tenantId=String(t.id);
    next();
  }
  auth.requireAuth=authenticate;
  auth.requireTenantAccess=access;
  app.post('/api/comunity/register',(_req,res)=>fail(res,403));
  app.post('/api/comunity/login',async(req,res)=>{
    const {email,password}=req.body||{};
    if(typeof email!=='string'||typeof password!=='string'||email.length>254||password.length>1024) return fail(res,400);
    // Explicit test-account namespace; ordinary accounts remain in Comunity.
    const source= /@example\.test$/i.test(email.trim()) ? 'qa':'comunity';
    const r=await call(source,{operation:'login',email:email.trim().toLowerCase(),password});
    if(r.status!==200||!r.data.session) return stageFail(res,r.status===401?401:r.status===429?429:502,'jwt_issuance','UPSTREAM_'+r.status+'_OR_SESSION_MISSING');
    if(!/^floot_built_app_session=[A-Za-z0-9_.-]+$/.test(r.data.session)) return stageFail(res,502,'session_transfer','UPSTREAM_COOKIE_FORMAT_INVALID');
    trace('jwt_issuance',200,'SIGNED_SESSION_RECEIVED');
    const o=await call(source,{operation:'overview',session:r.data.session});
    if(o.status===401) return stageFail(res,401,'jwt_verification','UPSTREAM_SESSION_REJECTED');
    if(o.status!==200||o.data.ok!==true||!Array.isArray(o.data.tenants)) return stageFail(res,502,'membership_lookup','UPSTREAM_'+o.status+'_OR_INVALID_RESPONSE');
    trace('jwt_verification',200,'SESSION_ACCEPTED');
    trace('membership_lookup',200,'MEMBERSHIPS_LOADED');
    trace('session_transfer',200,'LOGIN_RESPONSE_READY');
    setCookie(res,{source,session:r.data.session});
    res.set('Cache-Control','no-store').json({ok:true,tenant:o.data.tenants[0]||null,tenants:o.data.tenants});
  });
  // One-time, validated migration of a legacy token already owned by this browser.
  app.post('/api/comunity/session-transfer',(req,res,next)=>{
    req.vspBearerOnly=true;
    authenticate(req,res,next);
  },(req,res)=>{
    setCookie(res,parseBearer(req));
    res.set('Cache-Control','no-store').json({ok:true});
  });
  app.post('/api/comunity/logout',async(req,res)=>{
    const p=parse(req);
    if(!p){clearCookie(res);return fail(res,401);}
    const r=await call(p.source,{operation:'logout',session:p.session});
    clearCookie(res);
    if(r.status!==200)return fail(res,r.status===401?401:502);
    res.set('Cache-Control','no-store').json({ok:true});
  });
  app.get('/api/comunity/tenants',authenticate,(req,res)=>res.json({ok:true,tenants:req.vspSession.tenants}));
  for(const key of ['brands','pages','creations']) {
    app.get('/api/comunity/tenants/:tenantId/'+key,authenticate,access,(req,res)=>{
      const t=req.vspSession.tenants.find(x=>String(x.id)===req.params.tenantId);
      res.json({ok:true,[key]:Array.isArray(t[key])?t[key]:[]});
    });
  }
  // Do not send branch-scoped numeric identifiers to an unrelated local database.
  app.use('/api/comunity/tenants/:tenantId',authenticate,access,(req,res,next)=>{
    if(req.method==='POST' && req.path==='/creative/animate-5s')return next();
    return fail(res,503);
  });
  app.get('/api/comunity/auth-bridge-health',async(_req,res)=>{
    const results=await Promise.all(Object.keys(origins).map(async source=>({source,status:(await call(source,{operation:'health'})).status})));
    res.status(results.every(x=>x.status===200)?200:503).json({ok:results.every(x=>x.status===200),results});
  });
}

function attachUnifiedStage({ app, pool, bridgeBaseUrl, bridgeToken, geminiApiKey }) {
  const auth = createSharedSessionRegistry();
  app.locals.vspAuth = auth;
  attachFlootAuth(app, auth);

  const protectedRouter = express.Router();
  const guardedPaths = [
    '/tenants/:tenantId/brands',
    '/tenants/:tenantId/pages',
    '/tenants/:tenantId/meta-pages/bridge',
    '/tenants/:tenantId/meta-health',
    '/tenants/:tenantId/creations',
    '/tenants/:tenantId/creations/:creationId/clone',
    '/tenants/:tenantId/creations/:creationId/publish',
    '/tenants/:tenantId/creative/gemini-prompt',
    '/tenants/:tenantId/creative/animate-5s',
    '/tenants/:tenantId/page-agents/:fbPageId',
    '/tenants/:tenantId/page-agents/:fbPageId/simulate',
    '/tenants/:tenantId/ads/create-paused'
  ];

  for (const routePath of guardedPaths) {
    protectedRouter.use(routePath, auth.requireAuth, auth.requireTenantAccess);
  }

  protectedRouter.post('/tenants/:tenantId/creative/animate-5s', async (req, res) => {
    const { prompt = '', aspectRatio = '1:1', fbPageId = '' } = req.body || {};
    if (!String(prompt).trim()) {
      return res.status(400).json({ ok: false, error: 'Falta prompt para generar el video de 5 segundos.' });
    }
    try {
      const mp4Buf = await renderMp4Buffer({ prompt, aspectRatio });
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', 'inline; filename="vsp-animacion-5s.mp4"');
      if (fbPageId) res.setHeader('X-VSP-Bridge-Page', String(fbPageId));
      return res.status(200).send(mp4Buf);
    } catch (err) {
      return res.status(501).json({
        ok: false,
        error: 'No se pudo generar el MP4 en STAGE (verifica ffmpeg en el entorno de Render).',
        detail: err.message
      });
    }
  });

  protectedRouter.use(createComunityStageRouter({ pool, bridgeBaseUrl, bridgeToken }));
  protectedRouter.use(createGeminiAgentStageRouter({ pool, geminiApiKey }));

  app.use('/api/comunity', protectedRouter);
  return { auth, protectedRouter };
}

module.exports = { createSharedSessionRegistry, attachUnifiedStage };
