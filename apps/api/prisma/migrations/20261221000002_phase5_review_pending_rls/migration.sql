-- ============================================================================
-- Phase 5 Security Refinement: Split registration_reviews RLS Policy
-- Allows SELF_ONBOARDING applicants to INSERT ONLY initial PENDING review queue
-- entries (reviewer_person_id IS NULL) upon submission, while prohibiting
-- applicants from modifying or approving/rejecting any review record.
-- ============================================================================

DROP POLICY IF EXISTS "rls_reg_reviews_access" ON "public"."registration_reviews";

CREATE POLICY "rls_reg_reviews_select"
  ON "public"."registration_reviews"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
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
  );

CREATE POLICY "rls_reg_reviews_insert"
  ON "public"."registration_reviews"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "decision" = 'PENDING'::"RegistrationReviewDecision"
      AND "reviewer_person_id" IS NULL
      AND EXISTS (
        SELECT 1 FROM "public"."registration_applications" ra
        WHERE ra."id" = "application_id"
          AND ra."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

CREATE POLICY "rls_reg_reviews_admin_update"
  ON "public"."registration_reviews"
  FOR UPDATE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );
