-- ============================================================================
-- Phase 5 Security Audit Hardening Migration
-- 1. Scope submission_idempotency_key uniqueness per person (avoid global DoS).
-- 2. Enforce immutability triggers & least-privilege grants on consent_events,
--    terms_acceptances, and registration_reviews.
-- 3. Tighten SELF_ONBOARDING and WORKER_SYSTEM RLS policies to block SQL-level
--    status/approval/scan_status escalation and force RLS on Phase 5 tables.
-- ============================================================================

-- 1. Scope submission_idempotency_key per person rather than globally across users
DROP INDEX IF EXISTS "public"."registration_applications_submission_idempotency_key_key";
CREATE UNIQUE INDEX "registration_applications_person_id_submission_idempotency_key_key"
  ON "public"."registration_applications"("person_id", "submission_idempotency_key");

-- 2. Consent and review records must be strictly append-only (no UPDATE or DELETE)
CREATE TRIGGER "trg_consent_events_immutable"
  BEFORE UPDATE OR DELETE ON "public"."consent_events"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

CREATE TRIGGER "trg_terms_acceptances_immutable"
  BEFORE UPDATE OR DELETE ON "public"."terms_acceptances"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

CREATE TRIGGER "trg_registration_reviews_immutable"
  BEFORE UPDATE OR DELETE ON "public"."registration_reviews"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

-- 3. Tighten RLS policies on registration_applications, registration_documents, registration_reviews
DROP POLICY IF EXISTS "rls_reg_applications_access" ON "public"."registration_applications";
CREATE POLICY "rls_reg_applications_access"
  ON "public"."registration_applications"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'WORKER_SYSTEM'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'LOCAL_COORDINATOR')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'WORKER_SYSTEM'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
      AND "status" IN ('DRAFT', 'IN_PROGRESS', 'PENDING_SUBMISSION', 'NEEDS_CORRECTION', 'SUBMITTED', 'WITHDRAWN', 'EXPIRED')
      AND "approval_membership_id" IS NULL
    )
  );

CREATE OR REPLACE FUNCTION "public"."fn_reg_applications_self_onboarding_guard"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.current_role', true) = 'SELF_ONBOARDING' THEN
    IF NEW."status" IN ('APPROVED', 'REJECTED', 'UNDER_REVIEW') OR NEW."approval_membership_id" IS NOT NULL THEN
      RAISE EXCEPTION 'SELF_ONBOARDING cannot set review/approval status or membership link'
        USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'INSERT' THEN
      IF NEW."reviewed_by_person_id" IS NOT NULL OR NEW."review_started_at" IS NOT NULL OR NEW."reviewed_at" IS NOT NULL THEN
        RAISE EXCEPTION 'SELF_ONBOARDING cannot set reviewer fields on insert'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF OLD."status" IN ('APPROVED', 'REJECTED', 'UNDER_REVIEW') THEN
        RAISE EXCEPTION 'SELF_ONBOARDING cannot modify applications under review or finalized'
          USING ERRCODE = '42501';
      END IF;
      IF NEW."reviewed_by_person_id" IS DISTINCT FROM OLD."reviewed_by_person_id"
         OR NEW."review_started_at" IS DISTINCT FROM OLD."review_started_at"
         OR NEW."reviewed_at" IS DISTINCT FROM OLD."reviewed_at"
         OR NEW."correction_notes" IS DISTINCT FROM OLD."correction_notes"
         OR (
           NEW."decision_reason" IS DISTINCT FROM OLD."decision_reason"
           AND NEW."status" <> 'WITHDRAWN'::"RegistrationApplicationStatus"
         ) THEN
        RAISE EXCEPTION 'SELF_ONBOARDING cannot modify reviewer decision metadata'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_reg_applications_self_onboarding_guard"
  BEFORE INSERT OR UPDATE ON "public"."registration_applications"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_reg_applications_self_onboarding_guard"();

DROP POLICY IF EXISTS "rls_reg_documents_access" ON "public"."registration_documents";
CREATE POLICY "rls_reg_documents_access"
  ON "public"."registration_documents"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'WORKER_SYSTEM'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'LOCAL_COORDINATOR')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND EXISTS (
        SELECT 1 FROM "public"."registration_applications" ra
        WHERE ra."id" = "application_id"
          AND ra."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'WORKER_SYSTEM'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "uploaded_by_person_id"::text = current_setting('app.current_person_id', true)
      AND (
        "scan_status" = 'PENDING_SCAN'::"RegistrationDocumentScanStatus"
        OR "upload_status" IN (
          'SUPERSEDED'::"RegistrationDocumentUploadStatus",
          'DELETED'::"RegistrationDocumentUploadStatus"
        )
      )
      AND EXISTS (
        SELECT 1 FROM "public"."registration_applications" ra
        WHERE ra."id" = "application_id"
          AND ra."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

-- registration_reviews is strictly append-only; remove UPDATE policy
DROP POLICY IF EXISTS "rls_reg_reviews_admin_update" ON "public"."registration_reviews";

-- Force RLS across Phase 5 tables as defense-in-depth
ALTER TABLE "public"."registration_applications" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_requirement_snapshots" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_documents" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_consents" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_status_history" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_reviews" FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."registration_contact_verifications" FORCE ROW LEVEL SECURITY;

-- 4. Revoke DELETE/UPDATE on append-only consent, snapshot, history, and review tables from gitpronet_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    REVOKE DELETE, UPDATE ON
      "public"."consent_events",
      "public"."terms_acceptances",
      "public"."registration_consents",
      "public"."registration_status_history",
      "public"."registration_requirement_snapshots",
      "public"."registration_reviews"
    FROM "gitpronet_app";
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping audit grant hardening due to insufficient privileges';
END
$$;
