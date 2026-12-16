-- ER-09: preserve purchased identity slots, independent of OAuth credentials.
-- Existing confirmed rows remain authoritative. No data rewrite.
CREATE OR REPLACE FUNCTION comunity_protect_page_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN
    RAISE EXCEPTION 'DEFINITIVE_PAGE_BINDING' USING ERRCODE='23514';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
     NEW.brand_id IS DISTINCT FROM OLD.brand_id OR
     NEW.fb_page_id IS DISTINCT FROM OLD.fb_page_id THEN
    RAISE EXCEPTION 'DEFINITIVE_PAGE_BINDING' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comunity_definitive_page ON comunity_pages;
CREATE TRIGGER comunity_definitive_page BEFORE UPDATE OR DELETE ON comunity_pages
FOR EACH ROW EXECUTE FUNCTION comunity_protect_page_identity();
DROP TRIGGER IF EXISTS comunity_definitive_page_truncate ON comunity_pages;
CREATE TRIGGER comunity_definitive_page_truncate BEFORE TRUNCATE ON comunity_pages
FOR EACH STATEMENT EXECUTE FUNCTION comunity_protect_page_identity();
