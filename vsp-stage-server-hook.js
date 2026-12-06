const { Pool } = require('pg');
const { createComunityStageRouter } = require('./vsp-comunity-stage-router');

async function initStageSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS vsp_tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      pass_hash TEXT NOT NULL,
      max_brands INT NOT NULL DEFAULT 2,
      credits INT NOT NULL DEFAULT 25
    );
    CREATE TABLE IF NOT EXISTS vsp_brands (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vsp_pages (
      tenant_id TEXT NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
      fb_page_id TEXT NOT NULL,
      page_name TEXT NOT NULL,
      page_token TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (tenant_id, fb_page_id)
    );
    CREATE TABLE IF NOT EXISTS vsp_creations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
      brand_id TEXT,
      fb_page_id TEXT DEFAULT '',
      idea TEXT DEFAULT '',
      fb_caption TEXT DEFAULT '',
      fb_status TEXT NOT NULL DEFAULT 'draft',
      image_url TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function attachComunityStage(app) {
  const pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
    : null;

  if (pool) {
    initStageSchema(pool).catch(err => console.error('STAGE schema error:', err.message));
  }

  app.use(
    '/api/comunity',
    createComunityStageRouter({
      pool,
      bridgeBaseUrl: process.env.PAOLA_BRIDGE_URL || '',
      bridgeToken: process.env.PAOLA_BRIDGE_TOKEN || ''
    })
  );
}

module.exports = { attachComunityStage };
