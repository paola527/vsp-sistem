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

function attachUnifiedStage({ app, pool, bridgeBaseUrl, bridgeToken, geminiApiKey }) {
  const auth = createSharedSessionRegistry();
  app.locals.vspAuth = auth;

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
