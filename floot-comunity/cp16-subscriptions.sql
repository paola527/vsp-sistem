-- STAGE only. Existing memberships, credits and manually assigned limits are preserved.
CREATE TABLE IF NOT EXISTS comunity_cp16_coupons (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  days smallint NOT NULL DEFAULT 15 CHECK (days=15),
  tenant_id bigint UNIQUE REFERENCES comunity_tenants(id),
  capacity integer CHECK (capacity IN (1,3,5,8,10)),
  redeemed_at timestamptz,
  CHECK ((tenant_id IS NULL AND redeemed_at IS NULL AND capacity IS NULL)
      OR (tenant_id IS NOT NULL AND redeemed_at IS NOT NULL AND capacity IS NOT NULL))
);

-- Permanent V10 is an explicitly preassigned, one-tenant exception. Ordinary coupons remain 15 days.
ALTER TABLE comunity_cp16_coupons
  ADD COLUMN IF NOT EXISTS permanent_for_tenant bigint REFERENCES comunity_tenants(id);
DO $coupon$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='comunity_cp16_coupons'::regclass
   AND conname='cp16_permanent_coupon_scope') THEN
  ALTER TABLE comunity_cp16_coupons ADD CONSTRAINT cp16_permanent_coupon_scope CHECK (
   permanent_for_tenant IS NULL OR ((tenant_id IS NULL OR tenant_id=permanent_for_tenant)
    AND (capacity IS NULL OR capacity=10)));
 END IF;
END $coupon$;
CREATE UNIQUE INDEX IF NOT EXISTS cp16_one_permanent_coupon_per_tenant
 ON comunity_cp16_coupons(permanent_for_tenant) WHERE permanent_for_tenant IS NOT NULL;

-- Keep Stripe's original tenant binding and its unique subscription and request IDs.
ALTER TABLE comunity_stripe_test_checkout_bindings
  DROP CONSTRAINT IF EXISTS comunity_stripe_test_checkout_bindings_plan_id_check,
  ADD CONSTRAINT comunity_stripe_test_checkout_bindings_plan_id_check CHECK
    (plan_id IN ('vsp-199','vsp-399','cp16-v1','cp16-v3','cp16-v5','cp16-v8','cp16-v10'));
CREATE UNIQUE INDEX IF NOT EXISTS comunity_cp16_single_checkout
 ON comunity_stripe_test_checkout_bindings (tenant_id) WHERE plan_id LIKE 'cp16-v%';

ALTER TABLE comunity_tenant_page_limits
  ADD COLUMN IF NOT EXISTS cp16_capacity integer CHECK (cp16_capacity IN (1,3,5,8,10)),
  ADD COLUMN IF NOT EXISTS cp16_until timestamptz;
-- The underlying tenant row remains lockable by page selection and the agent.
CREATE OR REPLACE VIEW comunity_cp16_page_limits AS
 SELECT tenant_id,unlimited_pages,
 CASE WHEN unlimited_pages OR cp16_until IS NULL OR cp16_until<=now() THEN max_pages
      ELSE greatest(max_pages,cp16_capacity) END AS max_pages
 FROM comunity_tenant_page_limits;
