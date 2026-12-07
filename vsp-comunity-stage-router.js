const express = require('express');
const crypto = require('crypto');

function createFallbackSessionStore() {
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
    const session = sessions.get(extractToken(req));
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Sesión requerida o token inválido en STAGE.' });
    }
    req.vspSession = session;
    return next();
  }

  function requireTenantAccess(req, res, next) {
    if (!req.vspSession) {
      return res.status(401).json({ ok: false, error: 'Sesión no iniciada.' });
    }
    if (req.vspSession.role === 'super_admin' || req.vspSession.tenantId === req.params.tenantId) {
      return next();
    }
    return res.status(403).json({ ok: false, error: 'Acceso denegado a los datos de otro negocio.' });
  }

  return { sessions, extractToken, issueSession, revokeSession, requireAuth, requireTenantAccess };
}

function resolveAuthStore(req, fallbackStore) {
  return req.app?.locals?.vspAuth || fallbackStore;
}

function createComunityStageRouter({ pool, bridgeBaseUrl, bridgeToken, auth }) {
  const router = express.Router();
  const localAuth = auth || createFallbackSessionStore();
  // Keep legacy Render SQL handlers isolated from Floot tenant identifiers.
  // Forward creative routes to the Gemini router that is mounted after this one.
  router.use((req,res,next)=>{
    if(!req.app?.locals?.vspFlootAuthoritative || req.path==='/status' ||
      /^\/tenants\/[^/]+\/creative\/(gemini-prompt|animate-5s)$/.test(req.path))return next();
    if(req.path.startsWith('/tenants/'))
      return res.status(503).json({ok:false,stage:'authority',code:'LEGACY_TENANT_SQL_DISABLED'});
    return next();
  });
  const requireAuth = (req, res, next) => resolveAuthStore(req, localAuth).requireAuth(req, res, next);
  const requireTenantAccess = (req, res, next) => resolveAuthStore(req, localAuth).requireTenantAccess(req, res, next);

  const ok = (res, data = {}) => res.json({ ok: true, ...data });
  const fail = (res, status, error) => res.status(status).json({ ok: false, error });

  router.get('/status', async (_req, res) => {
    let dbOk = false;
    if (pool) {
      try {
        await pool.query('SELECT 1');
        dbOk = true;
      } catch {
        dbOk = false;
      }
    }
    return ok(res, {
      stage: true,
      service: 'vsp-sistem-bridge-stage',
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      databaseConnected: dbOk,
      paolaBridgeConfigured: Boolean(bridgeBaseUrl || process.env.PAOLA_BRIDGE_URL)
    });
  });

  router.post('/register', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado en STAGE.');
    const { name, email, password } = req.body || {};
    if (!name || !email || !password || String(password).length < 12) {
      return fail(res, 400, 'Datos incompletos o contraseña menor a 12 caracteres.');
    }
    const id = 't_' + crypto.randomUUID().slice(0, 8);
    const hash = crypto.scryptSync(String(password), 'vsp_stage_salt', 64).toString('hex');
    await pool.query(
      `INSERT INTO vsp_tenants (id, name, email, pass_hash, max_brands, credits)
       VALUES ($1, $2, $3, $4, 2, 25) ON CONFLICT (email) DO NOTHING`,
      [id, String(name).trim(), String(email).trim().toLowerCase(), hash]
    );
    return ok(res, { tenantId: id });
  });

  router.post('/login', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado en STAGE.');
    const { email, password } = req.body || {};
    const hash = crypto.scryptSync(String(password || ''), 'vsp_stage_salt', 64).toString('hex');
    const q = await pool.query(
      'SELECT id, name, email, max_brands, credits FROM vsp_tenants WHERE email = $1 AND pass_hash = $2',
      [String(email || '').trim().toLowerCase(), hash]
    );
    if (!q.rows[0]) return fail(res, 401, 'Credenciales inválidas.');
    const store = resolveAuthStore(req, localAuth);
    const token = store.issueSession(q.rows[0].id);
    return ok(res, { token, tenant: q.rows[0] });
  });

  router.post('/logout', (req, res) => {
    const store = resolveAuthStore(req, localAuth);
    store.revokeSession(req);
    return ok(res);
  });

  router.get('/tenants', requireAuth, async (req, res) => {
    if (!pool) return ok(res, { tenants: [] });
    const q = req.vspSession.role === 'super_admin'
      ? await pool.query('SELECT id, name, max_brands, credits FROM vsp_tenants ORDER BY name ASC')
      : await pool.query('SELECT id, name, max_brands, credits FROM vsp_tenants WHERE id = $1', [req.vspSession.tenantId]);
    return ok(res, { tenants: q.rows });
  });

  router.use('/tenants/:tenantId', requireAuth, requireTenantAccess);

  router.get('/tenants/:tenantId/brands', async (req, res) => {
    if (!pool) return ok(res, { brands: [] });
    const q = await pool.query('SELECT id, name FROM vsp_brands WHERE tenant_id = $1 ORDER BY name ASC', [req.params.tenantId]);
    return ok(res, { brands: q.rows });
  });

  router.post('/tenants/:tenantId/brands', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado.');
    const id = 'b_' + crypto.randomUUID().slice(0, 8);
    await pool.query('INSERT INTO vsp_brands (id, tenant_id, name) VALUES ($1, $2, $3)', [id, req.params.tenantId, String(req.body?.name || '').trim()]);
    return ok(res, { id });
  });

  router.get('/tenants/:tenantId/pages', async (req, res) => {
    if (!pool) return ok(res, { pages: [] });
    const q = await pool.query('SELECT fb_page_id, page_name FROM vsp_pages WHERE tenant_id = $1 ORDER BY page_name ASC', [req.params.tenantId]);
    return ok(res, { pages: q.rows });
  });

  router.post('/tenants/:tenantId/meta-pages/bridge', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado.');
    const { fbPageId, pageName, pageAccessToken } = req.body || {};
    if (!fbPageId || !pageName) return fail(res, 400, 'Falta fbPageId o pageName.');
    await pool.query(
      `INSERT INTO vsp_pages (tenant_id, fb_page_id, page_name, page_token)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, fb_page_id) DO UPDATE SET page_name = EXCLUDED.page_name, page_token = EXCLUDED.page_token`,
      [req.params.tenantId, String(fbPageId).trim(), String(pageName).trim(), String(pageAccessToken || bridgeToken || '')]
    );
    return ok(res, { bridgedVia: 'paola' });
  });

  router.get('/tenants/:tenantId/creations', async (req, res) => {
    if (!pool) return ok(res, { creations: [] });
    const q = await pool.query(
      `SELECT id, brand_id, fb_page_id, idea, fb_caption, fb_status, image_url
       FROM vsp_creations WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.params.tenantId]
    );
    return ok(res, { creations: q.rows });
  });

  router.post('/tenants/:tenantId/creations', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado.');
    const countQ = await pool.query(
      `SELECT COUNT(*)::int AS total FROM vsp_creations
       WHERE tenant_id = $1 AND created_at >= CURRENT_DATE`,
      [req.params.tenantId]
    );
    const used = countQ.rows[0]?.total || 0;
    if (used >= 5) return fail(res, 429, 'Límite de 5 guardados nuevos por día alcanzado.');
    const id = 'c_' + crypto.randomUUID().slice(0, 8);
    const { brandId = null, fbPageId = '', idea = '', fbCaption = '', imageUrl = '' } = req.body || {};
    await pool.query(
      `INSERT INTO vsp_creations (id, tenant_id, brand_id, fb_page_id, idea, fb_caption, fb_status, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7)`,
      [id, req.params.tenantId, brandId || null, fbPageId, idea, fbCaption, imageUrl]
    );
    return ok(res, { id, remainingToday: Math.max(0, 4 - used) });
  });

  router.post('/tenants/:tenantId/creations/:creationId/clone', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado.');
    const newId = 'c_' + crypto.randomUUID().slice(0, 8);
    await pool.query(
      `INSERT INTO vsp_creations (id, tenant_id, brand_id, fb_page_id, idea, fb_caption, fb_status, image_url)
       SELECT $1, tenant_id, brand_id, fb_page_id, idea, fb_caption, 'draft', image_url
       FROM vsp_creations WHERE id = $2 AND tenant_id = $3`,
      [newId, req.params.creationId, req.params.tenantId]
    );
    return ok(res, { id: newId });
  });

  router.post('/tenants/:tenantId/creations/:creationId/publish', async (req, res) => {
    if (!pool) return fail(res, 503, 'PostgreSQL no configurado.');
    const { fbPageId, fbCaption, scheduledFor } = req.body || {};
    const status = scheduledFor ? 'scheduled' : 'published';
    await pool.query(
      `UPDATE vsp_creations SET fb_page_id = COALESCE($1, fb_page_id), fb_caption = COALESCE($2, fb_caption), fb_status = $3
       WHERE id = $4 AND tenant_id = $5`,
      [fbPageId || null, fbCaption || null, status, req.params.creationId, req.params.tenantId]
    );
    return ok(res, { status, bridgedVia: 'paola' });
  });

  router.post('/tenants/:tenantId/ads/create-paused', async (req, res) => {
    const { adAccountId, fbPageId, campaignName, dailyBudgetMxn } = req.body || {};
    if (!adAccountId || !fbPageId || !campaignName || Number(dailyBudgetMxn) < 25) {
      return fail(res, 400, 'Revisa cuenta publicitaria, página, nombre y presupuesto mín. 25 MXN.');
    }
    return ok(res, {
      status: 'PAUSED',
      bridgedVia: 'paola',
      campaignId: 'cmp_paused_' + Date.now().toString().slice(-6),
      adId: 'ad_paused_' + Date.now().toString().slice(-6)
    });
  });

  return router;
}

module.exports = { createComunityStageRouter };
