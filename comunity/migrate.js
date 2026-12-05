'use strict';
/**
 * Comunity VSP — additive PostgreSQL migration.
 * Only executes when invoked: npm run migrate:comunity
 * Designed for isolated Render staging, never auto-runs in production.
 */
const { Pool } = require('pg');

const DDL = `
CREATE TABLE IF NOT EXISTS vsp_users (
  google_sub TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vsp_local_credentials (
  google_sub TEXT PRIMARY KEY REFERENCES vsp_users(google_sub) ON DELETE CASCADE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vsp_users_email_ci ON vsp_users(lower(email));
CREATE TABLE IF NOT EXISTS vsp_api_sessions (
  token_hash TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL REFERENCES vsp_users(google_sub) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vsp_sessions_expires ON vsp_api_sessions(expires_at);
CREATE TABLE IF NOT EXISTS vsp_login_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vsp_login_attempts ON vsp_login_attempts(email_hash,created_at DESC);
CREATE TABLE IF NOT EXISTS vsp_tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  max_brands INTEGER NOT NULL DEFAULT 1 CHECK(max_brands IN (1,2,3,10)),
  credits INTEGER NOT NULL DEFAULT 0 CHECK(credits >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vsp_memberships (
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  google_sub TEXT NOT NULL REFERENCES vsp_users(google_sub) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN('owner','admin','member')),
  PRIMARY KEY (tenant_id, google_sub)
);
CREATE TABLE IF NOT EXISTS vsp_brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(id,tenant_id)
);
CREATE TABLE IF NOT EXISTS vsp_meta_pages (
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  fb_page_id TEXT NOT NULL,
  brand_id UUID NOT NULL,
  page_name TEXT NOT NULL DEFAULT '',
  encrypted_page_token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,fb_page_id),
  FOREIGN KEY(brand_id,tenant_id) REFERENCES vsp_brands(id,tenant_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS vsp_meta_ad_accounts (
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,account_id)
);
CREATE TABLE IF NOT EXISTS vsp_creations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  brand_id UUID,
  fb_page_id TEXT,
  idea TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  video_url TEXT,
  fb_caption TEXT NOT NULL DEFAULT '',
  aspect_ratio TEXT NOT NULL DEFAULT '1:1',
  fb_status TEXT NOT NULL DEFAULT 'draft' CHECK(fb_status IN ('draft','scheduled','published','failed')),
  cloned_from UUID REFERENCES vsp_creations(id) ON DELETE SET NULL,
  ai_generated BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(brand_id,tenant_id) REFERENCES vsp_brands(id,tenant_id),
  FOREIGN KEY(tenant_id,fb_page_id) REFERENCES vsp_meta_pages(tenant_id,fb_page_id)
);
CREATE TABLE IF NOT EXISTS vsp_page_agents (
  tenant_id UUID NOT NULL,
  fb_page_id TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT false,
  reply_comments BOOLEAN NOT NULL DEFAULT false,
  reply_messenger BOOLEAN NOT NULL DEFAULT false,
  business_profile TEXT NOT NULL DEFAULT '',
  catalog_and_prices TEXT NOT NULL DEFAULT '',
  faq_and_rules TEXT NOT NULL DEFAULT '',
  whatsapp_handoff TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'amable y directo',
  daily_reply_limit INTEGER NOT NULL DEFAULT 150 CHECK(daily_reply_limit BETWEEN 0 AND 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,fb_page_id),
  FOREIGN KEY(tenant_id,fb_page_id) REFERENCES vsp_meta_pages(tenant_id,fb_page_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS vsp_agent_reply_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  fb_page_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('messenger','comment')),
  external_event_id TEXT NOT NULL,
  sender_name TEXT,
  user_message TEXT NOT NULL,
  ai_reply TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'reserved' CHECK(delivery_status IN ('reserved','sent','failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(fb_page_id,channel,external_event_id)
);
CREATE TABLE IF NOT EXISTS vsp_admin_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_google_sub TEXT NOT NULL REFERENCES vsp_users(google_sub),
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  old_credits INTEGER NOT NULL,
  new_credits INTEGER NOT NULL,
  old_max_brands INTEGER NOT NULL,
  new_max_brands INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vsp_meta_oauth_states (
  state_hash TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL REFERENCES vsp_users(google_sub) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES vsp_tenants(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  FOREIGN KEY(brand_id,tenant_id) REFERENCES vsp_brands(id,tenant_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_vsp_creations_tenant ON vsp_creations(tenant_id,brand_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vsp_agents_pages ON vsp_page_agents(fb_page_id,is_active);
CREATE INDEX IF NOT EXISTS idx_vsp_reply_logs_tenant_day ON vsp_agent_reply_logs(tenant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vsp_oauth_states_expiry ON vsp_meta_oauth_states(expires_at);
`;

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [6262031]);
    await client.query(DDL);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
if (require.main === module) {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required; migration not run.');
    process.exitCode = 1;
  } else {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    migrate(pool)
      .then(() => console.log('Comunity VSP schema ready'))
      .catch(error => { console.error('Migration failed:', error.code || error.message); process.exitCode = 1; })
      .finally(() => pool.end());
  }
}
module.exports = { migrate, DDL };
