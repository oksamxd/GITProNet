-- ============================================================================
-- Phase 3.1: Security Remediation (SEC-01)
-- Self-Scoped Country Discovery Policy on `memberships`
-- ============================================================================
-- Enables an authenticated Person to discover which active countries they hold
-- a Membership in BEFORE an active country context has been selected, while:
--   1. Preserving NOBYPASSRLS enforcement (never disables or weakens RLS),
--   2. Restricting access strictly to FOR SELECT (never INSERT/UPDATE/DELETE),
--   3. Requiring BOTH explicit role = 'SELF_COUNTRY_DISCOVERY' AND non-empty
--      app.current_person_id matching row person_id (zero cross-Person leakage).
-- ============================================================================

CREATE POLICY "rls_memberships_self_person_select"
  ON "memberships"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'SELF_COUNTRY_DISCOVERY'
    AND NULLIF(current_setting('app.current_person_id', true), '') IS NOT NULL
    AND "person_id"::text = current_setting('app.current_person_id', true)
  );
