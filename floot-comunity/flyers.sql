-- STAGE. Additive only. Existing receipts are never retroactively billed.
ALTER TABLE comunity_flyer_receipts
 ADD COLUMN IF NOT EXISTS revision_no smallint NOT NULL DEFAULT 0 CHECK (revision_no BETWEEN 0 AND 5),
 ADD COLUMN IF NOT EXISTS parent_creation text,
 ADD COLUMN IF NOT EXISTS replaced_by text,
 ADD COLUMN IF NOT EXISTS charged_at timestamptz,
 ADD COLUMN IF NOT EXISTS motion text,
 ADD COLUMN IF NOT EXISTS input_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS comunity_receipt_creation ON comunity_flyer_receipts(tenant_id,creation_id);
CREATE UNIQUE INDEX IF NOT EXISTS comunity_receipt_child ON comunity_flyer_receipts(tenant_id,parent_creation) WHERE parent_creation IS NOT NULL;
CREATE INDEX IF NOT EXISTS comunity_receipt_charges ON comunity_flyer_receipts(tenant_id) WHERE charged_at IS NOT NULL;
-- Short provider lease only. It neither grants a plan nor reserves a flyer.
CREATE TABLE IF NOT EXISTS comunity_flyer_jobs (
 tenant_id text NOT NULL, request_id text NOT NULL, input_hash text NOT NULL,
 parent_creation text, expires_at timestamptz NOT NULL, PRIMARY KEY(tenant_id, request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS comunity_flyer_edit_lease ON comunity_flyer_jobs(tenant_id,parent_creation) WHERE parent_creation IS NOT NULL;
