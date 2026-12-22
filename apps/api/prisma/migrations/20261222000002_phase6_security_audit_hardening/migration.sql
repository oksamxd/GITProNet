-- Phase 6 Security Audit Remediation Migration
-- 1. Enforce at most one active verified primary contact per (person_id, contact_type)
CREATE UNIQUE INDEX "uq_contacts_primary_per_person_type"
  ON "public"."contacts" ("person_id", "contact_type")
  WHERE "is_primary" = true AND "released_at" IS NULL;

-- 2. Enforce DELETED photo state integrity at database level
ALTER TABLE "public"."member_profile_photos"
  ADD CONSTRAINT "chk_member_profile_photos_deleted_timestamp"
  CHECK ("upload_status" <> 'DELETED' OR ("deleted_at" IS NOT NULL AND "is_current" = false));

-- 3. Defense-in-depth BEFORE DELETE guard blocking direct SQL deletions on membership_profiles
CREATE OR REPLACE FUNCTION "public"."fn_membership_profiles_no_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'membership_profiles rows are immutable historical snapshots and cannot be deleted';
END;
$$;

DROP TRIGGER IF EXISTS "trg_membership_profiles_no_delete" ON "public"."membership_profiles";

CREATE TRIGGER "trg_membership_profiles_no_delete"
  BEFORE DELETE ON "public"."membership_profiles"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."fn_membership_profiles_no_delete"();
