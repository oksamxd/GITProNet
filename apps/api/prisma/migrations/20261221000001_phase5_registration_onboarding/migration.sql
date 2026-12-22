-- ============================================================================
-- Phase 5: Resumable Registration and Member Onboarding
-- ============================================================================

CREATE TYPE "RegistrationApplicationStatus" AS ENUM (
  'DRAFT',
  'IN_PROGRESS',
  'PENDING_SUBMISSION',
  'SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_CORRECTION',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED'
);

CREATE TYPE "RegistrationDocumentUploadStatus" AS ENUM (
  'PENDING_UPLOAD',
  'UPLOADED',
  'SUPERSEDED',
  'DELETED'
);

CREATE TYPE "RegistrationDocumentScanStatus" AS ENUM (
  'PENDING_SCAN',
  'SCANNING',
  'CLEAN',
  'INFECTED',
  'SCAN_FAILED'
);

CREATE TYPE "RegistrationReviewDecision" AS ENUM (
  'PENDING',
  'APPROVED',
  'NEEDS_CORRECTION',
  'REJECTED'
);

-- 1. Registration Applications
CREATE TABLE "registration_applications" (
  "id" UUID NOT NULL,
  "application_number" VARCHAR(64) NOT NULL,
  "person_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "country_configuration_id" UUID NOT NULL,
  "policy_version_id" UUID NOT NULL,
  "membership_type" "MembershipType" NOT NULL,
  "status" "RegistrationApplicationStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "submission_idempotency_key" VARCHAR(128),
  "approval_membership_id" UUID,
  "preferred_language" VARCHAR(16) NOT NULL,
  "full_name" VARCHAR(200),
  "primary_location_id" UUID,
  "pincode" VARCHAR(20),
  "professional_group" "ProfessionalGroup",
  "skills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "experience_years" INTEGER,
  "availability_status" VARCHAR(64),
  "eligibility_answers" JSONB,
  "country_specific_data" JSONB,
  "inclusion_draft" JSONB,
  "applicant_notes" TEXT,
  "correction_notes" TEXT,
  "decision_reason" TEXT,
  "reviewed_by_person_id" UUID,
  "last_saved_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submitted_at" TIMESTAMPTZ(6),
  "review_started_at" TIMESTAMPTZ(6),
  "reviewed_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "registration_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_reg_applications_version_positive" CHECK ("version" >= 1),
  CONSTRAINT "chk_reg_applications_experience_nonneg" CHECK ("experience_years" IS NULL OR "experience_years" >= 0),
  CONSTRAINT "chk_reg_applications_expiry_valid" CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX "registration_applications_application_number_key" ON "registration_applications"("application_number");
CREATE UNIQUE INDEX "registration_applications_submission_idempotency_key_key" ON "registration_applications"("submission_idempotency_key");
CREATE UNIQUE INDEX "registration_applications_approval_membership_id_key" ON "registration_applications"("approval_membership_id");
CREATE UNIQUE INDEX "registration_applications_country_id_approval_membership_id_key" ON "registration_applications"("country_id", "approval_membership_id");
CREATE UNIQUE INDEX "registration_applications_country_id_id_key" ON "registration_applications"("country_id", "id");
CREATE UNIQUE INDEX "uq_reg_applications_active_person_country"
  ON "registration_applications"("person_id", "country_id")
  WHERE "status" NOT IN ('APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED');
CREATE INDEX "registration_applications_country_id_status_submitted_at_idx" ON "registration_applications"("country_id", "status", "submitted_at");
CREATE INDEX "registration_applications_person_id_status_idx" ON "registration_applications"("person_id", "status");
CREATE INDEX "registration_applications_country_id_primary_location_id_idx" ON "registration_applications"("country_id", "primary_location_id");

-- 2. Registration Requirement Snapshots
CREATE TABLE "registration_requirement_snapshots" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "country_configuration_id" UUID NOT NULL,
  "policy_version_id" UUID NOT NULL,
  "supported_languages" TEXT[] NOT NULL,
  "required_personal_fields" TEXT[] NOT NULL,
  "required_contact_types" "ContactType"[] NOT NULL,
  "required_document_types" TEXT[] NOT NULL,
  "required_terms_ids" TEXT[] NOT NULL,
  "eligibility_questions" JSONB NOT NULL,
  "country_field_schema" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "registration_requirement_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "registration_requirement_snapshots_application_id_key" ON "registration_requirement_snapshots"("application_id");
CREATE UNIQUE INDEX "registration_requirement_snapshots_country_id_application_id_key" ON "registration_requirement_snapshots"("country_id", "application_id");
CREATE INDEX "registration_requirement_snapshots_country_id_application_id_idx" ON "registration_requirement_snapshots"("country_id", "application_id");

-- 3. Registration Documents (metadata + scan state only; bytes reside in object storage)
CREATE TABLE "registration_documents" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "uploaded_by_person_id" UUID NOT NULL,
  "document_type" VARCHAR(64) NOT NULL,
  "storage_provider" VARCHAR(32) NOT NULL,
  "storage_bucket" VARCHAR(128) NOT NULL,
  "storage_key" VARCHAR(512) NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "file_extension" VARCHAR(16) NOT NULL,
  "declared_mime_type" VARCHAR(128) NOT NULL,
  "detected_mime_type" VARCHAR(128),
  "size_bytes" BIGINT,
  "sha256" VARCHAR(64),
  "upload_status" "RegistrationDocumentUploadStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
  "scan_status" "RegistrationDocumentScanStatus" NOT NULL DEFAULT 'PENDING_SCAN',
  "scan_engine" VARCHAR(64),
  "scan_details" VARCHAR(512),
  "scanned_at" TIMESTAMPTZ(6),
  "upload_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "uploaded_at" TIMESTAMPTZ(6),
  "replaced_by_document_id" UUID,
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "registration_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_reg_documents_size_positive" CHECK ("size_bytes" IS NULL OR "size_bytes" > 0)
);

CREATE UNIQUE INDEX "registration_documents_storage_bucket_storage_key_key" ON "registration_documents"("storage_bucket", "storage_key");
CREATE INDEX "registration_documents_country_id_application_id_upload_status_idx" ON "registration_documents"("country_id", "application_id", "upload_status");
CREATE INDEX "registration_documents_scan_status_upload_status_idx" ON "registration_documents"("scan_status", "upload_status");

-- 4. Registration Consents (immutable versioned declaration records)
CREATE TABLE "registration_consents" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "policy_version_id" UUID NOT NULL,
  "membership_terms_id" UUID,
  "consent_scope" "ConsentScope" NOT NULL,
  "consent_title" VARCHAR(200) NOT NULL,
  "content_hash" VARCHAR(128) NOT NULL,
  "version_number" INTEGER NOT NULL DEFAULT 1,
  "granted" BOOLEAN NOT NULL,
  "ip_hash" VARCHAR(128),
  "user_agent" VARCHAR(512),
  "consent_event_id" UUID NOT NULL,
  "terms_acceptance_id" UUID,
  "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "registration_consents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "registration_consents_application_id_consent_scope_content_hash_key"
  ON "registration_consents"("application_id", "consent_scope", "content_hash");
CREATE INDEX "registration_consents_country_id_person_id_idx" ON "registration_consents"("country_id", "person_id");

-- 5. Registration Status History
CREATE TABLE "registration_status_history" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "version_number" INTEGER NOT NULL,
  "previous_status" "RegistrationApplicationStatus",
  "new_status" "RegistrationApplicationStatus" NOT NULL,
  "actor_person_id" UUID,
  "actor_role" VARCHAR(64),
  "reason" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "registration_status_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "registration_status_history_country_id_application_id_created_at_idx" ON "registration_status_history"("country_id", "application_id", "created_at");

-- 6. Registration Reviews
CREATE TABLE "registration_reviews" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "reviewer_person_id" UUID,
  "decision" "RegistrationReviewDecision" NOT NULL DEFAULT 'PENDING',
  "notes" TEXT,
  "correction_fields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),

  CONSTRAINT "registration_reviews_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "registration_reviews_country_id_application_id_decision_idx" ON "registration_reviews"("country_id", "application_id", "decision");

-- 7. Registration Contact Verifications (OTP challenges; HMAC hash only)
CREATE TABLE "registration_contact_verifications" (
  "id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "application_id" UUID,
  "country_id" UUID,
  "contact_type" "ContactType" NOT NULL,
  "value_normalized" VARCHAR(255) NOT NULL,
  "code_hash" VARCHAR(128) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "delivery_provider" VARCHAR(64) NOT NULL,
  "provider_message_id" VARCHAR(128),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "registration_contact_verifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_reg_contact_verifications_expiry_valid" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "chk_reg_contact_verifications_attempts_nonneg" CHECK ("attempts" >= 0 AND "max_attempts" >= 1)
);

CREATE INDEX "registration_contact_verifications_person_id_contact_type_value_normalized_idx"
  ON "registration_contact_verifications"("person_id", "contact_type", "value_normalized");
CREATE INDEX "registration_contact_verifications_expires_at_verified_at_idx"
  ON "registration_contact_verifications"("expires_at", "verified_at");

-- Foreign Keys (composite country-scoped integrity where applicable)
ALTER TABLE "registration_applications"
  ADD CONSTRAINT "registration_applications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_country_configuration_id_fkey" FOREIGN KEY ("country_configuration_id") REFERENCES "country_configurations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_country_id_primary_location_id_fkey" FOREIGN KEY ("country_id", "primary_location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_reviewed_by_person_id_fkey" FOREIGN KEY ("reviewed_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_applications_country_id_approval_membership_id_fkey" FOREIGN KEY ("country_id", "approval_membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_requirement_snapshots"
  ADD CONSTRAINT "registration_requirement_snapshots_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_requirement_snapshots_country_configuration_id_fkey" FOREIGN KEY ("country_configuration_id") REFERENCES "country_configurations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_requirement_snapshots_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_documents"
  ADD CONSTRAINT "registration_documents_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_documents_uploaded_by_person_id_fkey" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_consents"
  ADD CONSTRAINT "registration_consents_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_consents_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_consents_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_consents_country_id_membership_terms_id_fkey" FOREIGN KEY ("country_id", "membership_terms_id") REFERENCES "membership_terms"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_consents_country_id_consent_event_id_fkey" FOREIGN KEY ("country_id", "consent_event_id") REFERENCES "consent_events"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_consents_terms_acceptance_id_fkey" FOREIGN KEY ("terms_acceptance_id") REFERENCES "terms_acceptances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_status_history"
  ADD CONSTRAINT "registration_status_history_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_status_history_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_reviews"
  ADD CONSTRAINT "registration_reviews_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_reviews_reviewer_person_id_fkey" FOREIGN KEY ("reviewer_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registration_contact_verifications"
  ADD CONSTRAINT "registration_contact_verifications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registration_contact_verifications_country_id_application_id_fkey" FOREIGN KEY ("country_id", "application_id") REFERENCES "registration_applications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Immutable history / consent triggers
CREATE OR REPLACE FUNCTION "public"."fn_registration_immutable_record"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Registration audit table % is immutable and cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER "trg_registration_consents_immutable"
  BEFORE UPDATE OR DELETE ON "public"."registration_consents"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

CREATE TRIGGER "trg_registration_status_history_immutable"
  BEFORE UPDATE OR DELETE ON "public"."registration_status_history"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

CREATE TRIGGER "trg_registration_requirement_snapshots_immutable"
  BEFORE UPDATE OR DELETE ON "public"."registration_requirement_snapshots"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_registration_immutable_record"();

-- Phase 5 Review Permissions
INSERT INTO "permission_definitions" ("id", "code", "name", "description", "category", "is_sensitive")
VALUES
  (gen_random_uuid(), 'registration:review:read', 'Read Submitted Registrations', 'View submitted and in-review registration applications and documents within authorized scope', 'ADMINISTRATION', false),
  (gen_random_uuid(), 'registration:review:decide', 'Decide Registration Applications', 'Request corrections, approve, or reject registration applications within authorized country', 'ADMINISTRATION', true)
ON CONFLICT ("code") DO UPDATE
SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "is_sensitive" = EXCLUDED."is_sensitive";

WITH mappings ("role_code", "perm_code") AS (
  VALUES
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'registration:review:read'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'registration:review:decide'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'registration:review:read'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'registration:review:decide'),
    ('LOCAL_COORDINATOR'::"SystemRoleCode", 'registration:review:read')
)
INSERT INTO "role_permissions" ("id", "role_code", "permission_id", "country_id")
SELECT gen_random_uuid(), m."role_code", pd."id", NULL
FROM mappings m
JOIN "permission_definitions" pd ON pd."code" = m."perm_code"
WHERE NOT EXISTS (
  SELECT 1 FROM "role_permissions" rp
  WHERE rp."role_code" = m."role_code"
    AND rp."permission_id" = pd."id"
    AND rp."country_id" IS NULL
);

-- PostgreSQL RLS on all Phase 5 registration tables
ALTER TABLE "public"."registration_applications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_applications_access"
  ON "public"."registration_applications"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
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
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  );

ALTER TABLE "public"."registration_requirement_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_snapshots_access"
  ON "public"."registration_requirement_snapshots"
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
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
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

ALTER TABLE "public"."registration_documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_documents_access"
  ON "public"."registration_documents"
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
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "uploaded_by_person_id"::text = current_setting('app.current_person_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."registration_applications" ra
        WHERE ra."id" = "application_id"
          AND ra."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

ALTER TABLE "public"."registration_consents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_consents_access"
  ON "public"."registration_consents"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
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
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  );

ALTER TABLE "public"."registration_status_history" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_status_history_access"
  ON "public"."registration_status_history"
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
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR current_setting('app.current_role', true) = 'WORKER_SYSTEM'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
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

ALTER TABLE "public"."registration_reviews" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_reviews_access"
  ON "public"."registration_reviews"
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
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

ALTER TABLE "public"."registration_contact_verifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_reg_contact_verifications_access"
  ON "public"."registration_contact_verifications"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'SELF_ONBOARDING'
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  );

-- Explicit non-deletable runtime grants for gitpronet_app on Phase 5 tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    GRANT SELECT, INSERT, UPDATE ON
      "public"."registration_applications",
      "public"."registration_requirement_snapshots",
      "public"."registration_documents",
      "public"."registration_consents",
      "public"."registration_status_history",
      "public"."registration_reviews",
      "public"."registration_contact_verifications"
    TO "gitpronet_app";
    REVOKE DELETE ON
      "public"."registration_applications",
      "public"."registration_requirement_snapshots",
      "public"."registration_documents",
      "public"."registration_consents",
      "public"."registration_status_history",
      "public"."registration_reviews",
      "public"."registration_contact_verifications"
    FROM "gitpronet_app";
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping Phase 5 table grant updates due to insufficient privileges';
END
$$;
