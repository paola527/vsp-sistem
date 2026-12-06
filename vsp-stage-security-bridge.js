const crypto = require('crypto');

function createStageAuthAndBridgeGuard({ pool, bridgeBaseUrl, bridgeToken }) {
  const tokens = new Map();

  function issueSession(tenantId, role = 'tenant') {
    const token = crypto.randomBytes(24).toString('hex');
    tokens.set(token, { tenantId, role, createdAt: Date.now() });
    return token;
  }

  function revokeSession(req) {
    const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (raw) tokens.delete(raw);
  }

  function requireAuth(req, res, next) {
    const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const session = raw ? tokens.get(raw) : null;
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Sesión requerida o token inválido en STAGE.' });
    }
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

  function attachGuards(router) {
    const guardRoutes = [
      '/tenants/:tenantId/brands',
      '/tenants/:tenantId/pages',
      '/tenants/:tenantId/meta-pages/bridge',
      '/tenants/:tenantId/meta-health',
      '/tenants/:tenantId/creations',
      '/tenants/:tenantId/creations/:creationId/clone',
      '/tenants/:tenantId/creations/:creationId/publish',
      '/tenants/:tenantId/page-agents/:fbPageId',
      '/tenants/:tenantId/page-agents/:fbPageId/simulate',
      '/tenants/:tenantId/ads/create-paused'
    ];
    for (const path of guardRoutes) {
      router.use(path, requireAuth, requireTenantAccess);
    }
    router.use('/super-admin', requireAuth, (req, res, next) => {
      if (req.vspSession.role !== 'super_admin') {
        return res.status(403).json({ ok: false, error: 'Permisos de administración requeridos.' });
      }
      return next();
    });
  }

  async function forwardToPaolaBridge(endpointPath, payload) {
    const base = bridgeBaseUrl || process.env.PAOLA_BRIDGE_URL || '';
    const secret = bridgeToken || process.env.PAOLA_BRIDGE_TOKEN || '';
    if (!base) {
      return {
        metaConfirmed: false,
        bridgeStatus: 'bridge_url_not_configured',
        detail: 'Registrado en STAGE; falta PAOLA_BRIDGE_URL para confirmar con Meta.'
      };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const resp = await fetch(new URL(endpointPath, base).toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(secret ? { Authorization: 'Bearer ' + secret } : {})
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok || body.ok === false) {
        return {
          metaConfirmed: false,
          bridgeStatus: 'bridge_rejected',
          detail: body.error || `Puente Paola respondió HTTP ${resp.status}.`
        };
      }
      return {
        metaConfirmed: Boolean(body.metaConfirmed ?? body.published ?? body.id),
        bridgeStatus: 'bridge_accepted',
        remoteId: body.id || body.postId || body.campaignId || null,
        detail: body.detail || 'Procesado por puente de Paola.'
      };
    } catch (err) {
      return {
        metaConfirmed: false,
        bridgeStatus: err?.name === 'AbortError' ? 'bridge_timeout' : 'bridge_unreachable',
        detail: `Guardado en STAGE; sin confirmación directa del puente Paola (${err.message}).`
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { pool, issueSession, revokeSession, requireAuth, requireTenantAccess, attachGuards, forwardToPaolaBridge };
}

module.exports = { createStageAuthAndBridgeGuard };
