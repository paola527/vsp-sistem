-- OAuth credentials stay in Render. Only managed business identities count here.
CREATE TABLE IF NOT EXISTS comunity_channel_businesses (
  tenant_id bigint NOT NULL REFERENCES comunity_tenants(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('tiktok','youtube','telegram')),
  account_id text NOT NULL CHECK (char_length(account_id) BETWEEN 1 AND 256 AND btrim(account_id) = account_id),
  brand_id bigint NOT NULL,
  PRIMARY KEY (tenant_id,platform,account_id),
  FOREIGN KEY (brand_id,tenant_id) REFERENCES comunity_brands(id,tenant_id)
);
