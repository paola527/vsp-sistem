-- Render only. Requests are intent, never proof of payment or entitlement.
CREATE TABLE IF NOT EXISTS vsp_cp16_plan_requests (
 tenant_id text PRIMARY KEY, capacity integer NOT NULL CHECK(capacity IN (1,3,5,8,10)),
 requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vsp_cp16_coupons (
 code_hash text PRIMARY KEY CHECK(code_hash ~ '^[0-9a-f]{64}$'),
 capacity smallint NOT NULL CHECK(capacity IN (1,3,5,8,10)),
 permanent boolean NOT NULL DEFAULT false CHECK(NOT permanent OR capacity=10),
 reserved_for text CHECK(reserved_for ~ '^[1-9][0-9]{0,18}$'),
 issued_at timestamptz NOT NULL DEFAULT now(),
 disabled_at timestamptz,
 redeemed_by text CHECK(redeemed_by ~ '^[1-9][0-9]{0,18}$'),
 redeemed_at timestamptz,
 CHECK(NOT permanent OR reserved_for IS NOT NULL),
 CHECK((redeemed_at IS NULL)=(redeemed_by IS NULL)),
 CHECK(reserved_for IS NULL OR redeemed_by IS NULL OR reserved_for=redeemed_by),
 UNIQUE(code_hash,redeemed_by,capacity,permanent)
);
CREATE TABLE IF NOT EXISTS vsp_cp16_subscriptions (
 tenant_id text PRIMARY KEY CHECK(tenant_id ~ '^[1-9][0-9]{0,18}$'),
 capacity smallint NOT NULL CHECK(capacity IN (1,3,5,8,10)),
 permanent boolean NOT NULL,
 coupon_hash text UNIQUE NOT NULL,
 activated_at timestamptz NOT NULL, expires_at timestamptz,
 total_mxn integer NOT NULL DEFAULT 0 CHECK(total_mxn=0),
 CHECK((permanent AND capacity=10 AND expires_at IS NULL) OR
  (NOT permanent AND expires_at IS NOT NULL AND expires_at=activated_at+interval '360 hours')),
 FOREIGN KEY(coupon_hash,tenant_id,capacity,permanent)
  REFERENCES vsp_cp16_coupons(code_hash,redeemed_by,capacity,permanent)
);
-- Reserve a distinct, JS-safe numeric range for Render media. Existing IDs stay unchanged.
CREATE TABLE IF NOT EXISTS vsp_cp16_media (
 id bigint GENERATED ALWAYS AS IDENTITY (START WITH 8000000000000000 MAXVALUE 9007199254740991) PRIMARY KEY,
 tenant_id text NOT NULL,brand_id text NOT NULL,business_key text NOT NULL,
 request_id uuid NOT NULL,input_hash text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('flyer','guest','import')),
 idea text NOT NULL,aspect_ratio text,media_url text NOT NULL,title text,
 revision smallint NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 5),
 parent_id bigint UNIQUE REFERENCES vsp_cp16_media(id),replaced boolean NOT NULL DEFAULT false,
 approved_at timestamptz,saved_at timestamptz,motion text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,request_id),
 CHECK(saved_at IS NULL OR (approved_at IS NOT NULL AND NOT replaced))
);
CREATE INDEX IF NOT EXISTS vsp_cp16_media_scope ON vsp_cp16_media(tenant_id,brand_id,business_key,created_at DESC);
CREATE INDEX IF NOT EXISTS vsp_cp16_media_usage ON vsp_cp16_media(tenant_id) WHERE saved_at IS NOT NULL AND kind='flyer';
CREATE TABLE IF NOT EXISTS vsp_cp16_flyer_jobs (
 tenant_id text NOT NULL,request_id uuid NOT NULL,input_hash text NOT NULL,
 lease_id uuid NOT NULL,parent_id bigint UNIQUE REFERENCES vsp_cp16_media(id),
 expires_at timestamptz NOT NULL,PRIMARY KEY(tenant_id,request_id)
);
CREATE TABLE IF NOT EXISTS vsp_cp16_flyer_styles (
 tenant_id text NOT NULL,brand_id text NOT NULL,business_key text NOT NULL,
 logo text NOT NULL CHECK(length(logo)<=700000),color text NOT NULL,style text NOT NULL,
 PRIMARY KEY(tenant_id,brand_id,business_key)
);
-- Separate, optional TEST bindings. A coupon never creates a checkout or a customer.
CREATE TABLE IF NOT EXISTS vsp_cp16_test_checkouts (
 tenant_id text PRIMARY KEY, capacity smallint NOT NULL CHECK(capacity IN (1,3,5,8,10)),
 request_id uuid UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 checkout_id text UNIQUE, subscription_id text UNIQUE,customer_id text,
 paid_until timestamptz, paid_amount integer,
 CHECK(paid_until IS NULL OR (subscription_id IS NOT NULL AND customer_id IS NOT NULL
   AND checkout_id IS NOT NULL AND paid_amount IS NOT NULL AND paid_amount>0))
);
CREATE TABLE IF NOT EXISTS vsp_cp16_v10_grants (
 account_hash text PRIMARY KEY CHECK(account_hash ~ '^[a-f0-9]{64}$'),
 capacity smallint NOT NULL DEFAULT 10 CHECK(capacity=10),
 permanent boolean NOT NULL DEFAULT true CHECK(permanent),
 total_mxn integer NOT NULL DEFAULT 0 CHECK(total_mxn=0),
 session_hash text, tenant_id text UNIQUE REFERENCES vsp_cp16_subscriptions(tenant_id)
);

-- Sandbox only. A hold becomes a debit in the transaction inserting the MP4.
CREATE TABLE IF NOT EXISTS vsp_fruta_test_credits (
 tenant_id text NOT NULL, brand_id text NOT NULL,business_key text NOT NULL,
 id uuid PRIMARY KEY, session_id text UNIQUE,intent text UNIQUE,
 state text NOT NULL,delta integer NOT NULL,cents integer,expires timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((delta>0 AND cents IS NOT NULL AND cents>0 AND state IN ('pending','paid','expired'))
     OR (delta<0 AND expires IS NOT NULL AND state IN ('held','spent','released'))),
 CHECK (state<>'paid' OR (intent IS NOT NULL AND session_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS vsp_fruta_test_pending ON vsp_fruta_test_credits(tenant_id,brand_id,business_key) WHERE state='pending';

CREATE TABLE IF NOT EXISTS vsp_fruta_live_credits (LIKE vsp_fruta_test_credits INCLUDING ALL);

CREATE TABLE IF NOT EXISTS vsp_cp16_campaigns (
 tenant_id text NOT NULL, brand_id text NOT NULL, business_key text NOT NULL,
 id uuid NOT NULL, goal text NOT NULL, plan jsonb NOT NULL, profile boolean NOT NULL,
 source_id text, flyer_request uuid NOT NULL, video_request uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,brand_id,business_key,id)
);
CREATE INDEX IF NOT EXISTS vsp_campaign_recent ON vsp_cp16_campaigns(tenant_id,brand_id,business_key,created_at DESC);

-- Historical plans were exclusively prepared by Kimi.
ALTER TABLE vsp_cp16_campaigns ADD COLUMN IF NOT EXISTS planner text NOT NULL DEFAULT 'kimi'
 CHECK (planner IN ('kimi','gemini','mixed'));

-- Fence simultaneous planner requests across Render instances. No prompt or API key is stored.
CREATE TABLE IF NOT EXISTS vsp_cp16_planner_leases (
 tenant_id text NOT NULL,brand_id text NOT NULL,business_key text NOT NULL,
 token uuid NOT NULL,expires timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,brand_id,business_key)
);

-- Only the general balance contribution. Stripe deposits remain scoped.
ALTER TABLE vsp_fruta_live_credits ADD COLUMN IF NOT EXISTS general_units integer NOT NULL DEFAULT 0;
ALTER TABLE vsp_fruta_live_credits ADD COLUMN IF NOT EXISTS general_ref uuid;
CREATE UNIQUE INDEX IF NOT EXISTS vsp_fruta_general_ref ON vsp_fruta_live_credits(general_ref) WHERE general_ref IS NOT NULL;

ALTER TABLE vsp_cp16_campaigns ADD COLUMN IF NOT EXISTS review jsonb NOT NULL DEFAULT '{}'::jsonb;
