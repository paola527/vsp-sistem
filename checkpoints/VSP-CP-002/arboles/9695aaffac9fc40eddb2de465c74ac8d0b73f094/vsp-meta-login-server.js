const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 4000);

const META_APP_ID = String(process.env.META_APP_ID || '').trim();
const META_APP_SECRET = String(process.env.META_APP_SECRET || '').trim();
const META_REDIRECT_URI = String(
  process.env.META_REDIRECT_URI || `http://localhost:${PORT}/api/meta/callback`
).trim();
const GRAPH_VERSION = String(process.env.META_GRAPH_VERSION || 'v22.0').trim();
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '*').trim();
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || '').trim();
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
