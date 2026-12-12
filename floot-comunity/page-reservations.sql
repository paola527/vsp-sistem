CREATE TABLE IF NOT EXISTS comunity_page_reservations (
  tenant_id bigint NOT NULL REFERENCES comunity_tenants(id) ON DELETE CASCADE,
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  user_id bigint NOT NULL, brand_id bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,request_hash)
);
