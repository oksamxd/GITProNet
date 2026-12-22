-- ============================================================================
-- Phase 3: OIDC Auth Transactions, Revocable Server-Side Sessions,
-- Audit RLS Tightening, and Runtime LOGIN/NOBYPASSRLS Role Configuration
-- ============================================================================

-- 1. Revocable Server-Side Sessions (hashes only, never raw tokens)
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "auth_identity_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "csrf_token_hash" VARCHAR(128) NOT NULL,
    "active_country_id" UUID,
    "user_agent_hash" VARCHAR(128),
    "ip_hash" VARCHAR(128),
    "rotated_from_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revocation_reason" VARCHAR(128),

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "auth_sessions_token_hash_key" ON "auth_sessions"("token_hash");
CREATE INDEX "auth_sessions_person_id_revoked_at_expires_at_idx" ON "auth_sessions"("person_id", "revoked_at", "expires_at");
CREATE INDEX "auth_sessions_auth_identity_id_idx" ON "auth_sessions"("auth_identity_id");
CREATE INDEX "auth_sessions_active_country_id_idx" ON "auth_sessions"("active_country_id");

ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_person_id_fkey"
    FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_auth_identity_id_fkey"
    FOREIGN KEY ("auth_identity_id") REFERENCES "auth_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_active_country_id_fkey"
    FOREIGN KEY ("active_country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "auth_sessions"
    ADD CONSTRAINT "chk_auth_sessions_expiry_valid" CHECK ("expires_at" > "created_at");

-- 2. Short-Lived Single-Use OIDC Auth Transactions (PKCE, state, nonce, browser binding)
CREATE TABLE "oidc_auth_transactions" (
    "id" UUID NOT NULL,
    "state_hash" VARCHAR(128) NOT NULL,
    "nonce_hash" VARCHAR(128) NOT NULL,
    "code_verifier_encrypted" TEXT NOT NULL,
    "browser_binding_hash" VARCHAR(128) NOT NULL,
    "issuer" VARCHAR(512) NOT NULL,
    "redirect_uri" VARCHAR(512) NOT NULL,
    "return_to" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oidc_auth_transactions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "oidc_auth_transactions_state_hash_key" ON "oidc_auth_transactions"("state_hash");
CREATE INDEX "oidc_auth_transactions_expires_at_consumed_at_idx" ON "oidc_auth_transactions"("expires_at", "consumed_at");

ALTER TABLE "oidc_auth_transactions"
    ADD CONSTRAINT "chk_oidc_auth_transactions_expiry_valid" CHECK ("expires_at" > "created_at");

-- 3. Tighten Audit RLS Policy (remove unconditional country_id IS NULL read exposure)
DROP POLICY IF EXISTS "rls_audit_events_country_isolation" ON "audit_events";
DROP POLICY IF EXISTS "rls_audit_events_country_select" ON "audit_events";
DROP POLICY IF EXISTS "rls_audit_events_country_insert" ON "audit_events";

CREATE POLICY "rls_audit_events_country_select"
  ON "audit_events"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

CREATE POLICY "rls_audit_events_country_insert"
  ON "audit_events"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR current_setting('app.audit_write_system', true) = 'true'
  );

-- 4. Provision Runtime Application Role (LOGIN, NOSUPERUSER, NOBYPASSRLS) & Grants
-- Note: Passwords for LOGIN roles must be set by DBA/ops out-of-band in staging/production,
-- never hardcoded in committed migrations.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    CREATE ROLE "gitpronet_app" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE "gitpronet_app" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  GRANT USAGE ON SCHEMA public TO "gitpronet_app";
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO "gitpronet_app";
  GRANT SELECT, INSERT, UPDATE, DELETE ON "oidc_auth_transactions" TO "gitpronet_app";
  REVOKE DELETE ON "audit_events", "journals", "journal_lines", "payments", "receipts", "membership_identifiers", "auth_sessions" FROM "gitpronet_app";

  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE ON TABLES TO "gitpronet_app";
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping gitpronet_app role provisioning/alteration due to insufficient privileges';
END
$$;
