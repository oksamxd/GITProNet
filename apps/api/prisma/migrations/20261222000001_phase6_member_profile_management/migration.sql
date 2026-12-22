-- ============================================================================
-- Phase 6: Member Profile Management
-- 1. Create `member_profile_photos` for private malware-scanned profile photos.
-- 2. Enforce strict person + country PostgreSQL RLS & FORCE ROW LEVEL SECURITY
--    across `memberships` and child membership tables (`membership_identifiers`,
--    `membership_profiles`, `membership_entitlements`, `membership_history`,
--    `membership_reviews`, `member_profile_photos`).
-- 3. Add DB triggers protecting immutable/protected membership fields and
--    blocking member-role SQL escalation of scan_status or student categories.
-- ============================================================================

-- 1. Member Profile Photos Table
CREATE TABLE "public"."member_profile_photos" (
  "id" UUID NOT NULL,
  "membership_id" UUID NOT NULL,
  "person_id" UUID NOT NULL,
  "country_id" UUID NOT NULL,
  "storage_provider" VARCHAR(32) NOT NULL,
  "storage_bucket" VARCHAR(128) NOT NULL,
  "storage_key" VARCHAR(512) NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "file_extension" VARCHAR(16) NOT NULL,
  "declared_mime_type" VARCHAR(64) NOT NULL,
  "detected_mime_type" VARCHAR(64),
  "size_bytes" BIGINT,
  "sha256" VARCHAR(128),
  "upload_status" "public"."RegistrationDocumentUploadStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
  "scan_status" "public"."RegistrationDocumentScanStatus" NOT NULL DEFAULT 'PENDING_SCAN',
  "scan_engine" VARCHAR(64),
  "scan_details" VARCHAR(512),
  "scanned_at" TIMESTAMPTZ(6),
  "is_current" BOOLEAN NOT NULL DEFAULT false,
  "upload_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "uploaded_at" TIMESTAMPTZ(6),
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "member_profile_photos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_member_profile_photos_size_positive" CHECK ("size_bytes" IS NULL OR "size_bytes" > 0),
  CONSTRAINT "chk_member_profile_photos_mime_image" CHECK (
    "declared_mime_type" IN ('image/jpeg', 'image/png', 'image/webp')
    AND ("detected_mime_type" IS NULL OR "detected_mime_type" IN ('image/jpeg', 'image/png', 'image/webp'))
  ),
  CONSTRAINT "chk_member_profile_photos_current_valid" CHECK (
    "is_current" = false
    OR (
      "upload_status" = 'UPLOADED'::"public"."RegistrationDocumentUploadStatus"
      AND "scan_status" = 'CLEAN'::"public"."RegistrationDocumentScanStatus"
      AND "deleted_at" IS NULL
    )
  )
);

CREATE UNIQUE INDEX "member_profile_photos_storage_bucket_storage_key_key"
  ON "public"."member_profile_photos"("storage_bucket", "storage_key");
CREATE UNIQUE INDEX "uq_member_profile_photos_current"
  ON "public"."member_profile_photos"("membership_id")
  WHERE "is_current" = true;
CREATE INDEX "member_profile_photos_country_id_membership_id_upload_status_idx"
  ON "public"."member_profile_photos"("country_id", "membership_id", "upload_status");
CREATE INDEX "member_profile_photos_scan_status_upload_status_idx"
  ON "public"."member_profile_photos"("scan_status", "upload_status");
CREATE INDEX "member_profile_photos_person_id_idx"
  ON "public"."member_profile_photos"("person_id");

ALTER TABLE "public"."member_profile_photos"
  ADD CONSTRAINT "member_profile_photos_country_id_membership_id_fkey"
    FOREIGN KEY ("country_id", "membership_id")
    REFERENCES "public"."memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "member_profile_photos_person_id_fkey"
    FOREIGN KEY ("person_id")
    REFERENCES "public"."persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "member_profile_photos_country_id_fkey"
    FOREIGN KEY ("country_id")
    REFERENCES "public"."countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Database Integrity & Anti-Escalation Triggers
CREATE OR REPLACE FUNCTION "public"."fn_member_profile_photos_member_guard"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW."scan_status" <> 'PENDING_SCAN'::"public"."RegistrationDocumentScanStatus"
         OR NEW."is_current" = true THEN
        RAISE EXCEPTION 'Member role cannot pre-mark profile photograph CLEAN or current'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW."scan_status" IS DISTINCT FROM OLD."scan_status"
         OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
         OR NEW."detected_mime_type" IS DISTINCT FROM OLD."detected_mime_type"
         OR NEW."storage_key" IS DISTINCT FROM OLD."storage_key"
         OR NEW."is_current" = true THEN
        RAISE EXCEPTION 'Member role cannot alter verified scan metadata or force current photo'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_member_profile_photos_member_guard"
  BEFORE INSERT OR UPDATE ON "public"."member_profile_photos"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_member_profile_photos_member_guard"();

CREATE OR REPLACE FUNCTION "public"."fn_membership_profiles_member_guard"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_person_id UUID;
  v_reg_status "public"."RegistrationStatus";
  v_membership_type "public"."MembershipType";
BEGIN
  IF current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF') THEN
    IF TG_OP = 'INSERT' THEN
      SELECT "person_id", "registration_status", "membership_type"
      INTO v_person_id, v_reg_status, v_membership_type
      FROM "public"."memberships"
      WHERE "id" = NEW."membership_id" AND "country_id" = NEW."country_id";

      IF v_person_id IS NULL
         OR v_person_id::text IS DISTINCT FROM current_setting('app.current_person_id', true)
         OR v_reg_status <> 'VERIFIED'::"public"."RegistrationStatus" THEN
        RAISE EXCEPTION 'Member profile updates require an active verified membership owned by caller'
          USING ERRCODE = '42501';
      END IF;

      IF v_membership_type = 'STUDENT'::"public"."MembershipType"
         AND NEW."professional_group" IS NOT NULL THEN
        RAISE EXCEPTION 'Student members cannot assign a professional category'
          USING ERRCODE = '23514';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      -- Preserve historical profile versions as immutable except toggling is_current -> false when superseding
      IF NEW."is_current" <> false
         OR NEW."version" IS DISTINCT FROM OLD."version"
         OR NEW."full_name" IS DISTINCT FROM OLD."full_name"
         OR NEW."preferred_language" IS DISTINCT FROM OLD."preferred_language"
         OR NEW."primary_location_id" IS DISTINCT FROM OLD."primary_location_id"
         OR NEW."pincode" IS DISTINCT FROM OLD."pincode"
         OR NEW."professional_group" IS DISTINCT FROM OLD."professional_group"
         OR NEW."skills" IS DISTINCT FROM OLD."skills"
         OR NEW."experience_years" IS DISTINCT FROM OLD."experience_years"
         OR NEW."availability_status" IS DISTINCT FROM OLD."availability_status" THEN
        RAISE EXCEPTION 'Historical membership profile versions cannot be mutated in place; create a new version'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_membership_profiles_member_guard"
  BEFORE INSERT OR UPDATE ON "public"."membership_profiles"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_membership_profiles_member_guard"();

CREATE OR REPLACE FUNCTION "public"."fn_membership_history_immutable"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Membership history is append-only and cannot be modified or deleted'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "trg_membership_history_immutable"
  BEFORE UPDATE OR DELETE ON "public"."membership_history"
  FOR EACH ROW EXECUTE FUNCTION "public"."fn_membership_history_immutable"();

-- 3. Tighten `memberships` & Enable/Force RLS Across All Membership Child Tables

-- Replace Phase 2/3.1 policies on `memberships` with role-aware least-privilege policies
DROP POLICY IF EXISTS "rls_memberships_country_isolation" ON "public"."memberships";
DROP POLICY IF EXISTS "rls_memberships_self_person_select" ON "public"."memberships";

CREATE POLICY "rls_memberships_select"
  ON "public"."memberships"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'SELF_COUNTRY_DISCOVERY'
      AND NULLIF(current_setting('app.current_person_id', true), '') IS NOT NULL
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND NULLIF(current_setting('app.current_person_id', true), '') IS NOT NULL
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'SPONSOR', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

CREATE POLICY "rls_memberships_admin_insert"
  ON "public"."memberships"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

CREATE POLICY "rls_memberships_admin_update"
  ON "public"."memberships"
  FOR UPDATE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

ALTER TABLE "public"."memberships" FORCE ROW LEVEL SECURITY;

-- `membership_identifiers`
ALTER TABLE "public"."membership_identifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membership_identifiers" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_membership_identifiers_select"
  ON "public"."membership_identifiers"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_identifiers"."membership_id"
          AND m."country_id" = "public"."membership_identifiers"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

CREATE POLICY "rls_membership_identifiers_admin_insert"
  ON "public"."membership_identifiers"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

-- `membership_profiles`
ALTER TABLE "public"."membership_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membership_profiles" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_membership_profiles_select"
  ON "public"."membership_profiles"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_profiles"."membership_id"
          AND m."country_id" = "public"."membership_profiles"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

CREATE POLICY "rls_membership_profiles_write"
  ON "public"."membership_profiles"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_profiles"."membership_id"
          AND m."country_id" = "public"."membership_profiles"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
          AND m."registration_status" = 'VERIFIED'::"public"."RegistrationStatus"
      )
    )
  );

CREATE POLICY "rls_membership_profiles_update"
  ON "public"."membership_profiles"
  FOR UPDATE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_profiles"."membership_id"
          AND m."country_id" = "public"."membership_profiles"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
          AND m."registration_status" = 'VERIFIED'::"public"."RegistrationStatus"
      )
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_profiles"."membership_id"
          AND m."country_id" = "public"."membership_profiles"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
          AND m."registration_status" = 'VERIFIED'::"public"."RegistrationStatus"
      )
    )
  );

-- `membership_entitlements`
ALTER TABLE "public"."membership_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membership_entitlements" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_membership_entitlements_select"
  ON "public"."membership_entitlements"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_entitlements"."membership_id"
          AND m."country_id" = "public"."membership_entitlements"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

CREATE POLICY "rls_membership_entitlements_admin_write"
  ON "public"."membership_entitlements"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

CREATE POLICY "rls_membership_entitlements_admin_update"
  ON "public"."membership_entitlements"
  FOR UPDATE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

-- `membership_history`
ALTER TABLE "public"."membership_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membership_history" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_membership_history_select"
  ON "public"."membership_history"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."membership_history"."membership_id"
          AND m."country_id" = "public"."membership_history"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

CREATE POLICY "rls_membership_history_admin_insert"
  ON "public"."membership_history"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN (
        'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'WORKER_SYSTEM'
      )
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

-- `membership_reviews` (admin/coordinator/worker only; never direct member read/write)
ALTER TABLE "public"."membership_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membership_reviews" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_membership_reviews_admin_access"
  ON "public"."membership_reviews"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

-- `member_profile_photos`
ALTER TABLE "public"."member_profile_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."member_profile_photos" FORCE ROW LEVEL SECURITY;

CREATE POLICY "rls_member_profile_photos_access"
  ON "public"."member_profile_photos"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'LOCAL_COORDINATOR', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND "person_id"::text = current_setting('app.current_person_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) IN ('COUNTRY_ADMIN', 'WORKER_SYSTEM')
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
    OR (
      current_setting('app.current_role', true) IN ('MEMBER', 'STUDENT', 'MEMBER_SELF')
      AND "country_id"::text = current_setting('app.current_country_id', true)
      AND "person_id"::text = current_setting('app.current_person_id', true)
      AND (
        "scan_status" = 'PENDING_SCAN'::"public"."RegistrationDocumentScanStatus"
        OR "upload_status" IN (
          'SUPERSEDED'::"public"."RegistrationDocumentUploadStatus",
          'DELETED'::"public"."RegistrationDocumentUploadStatus"
        )
      )
      AND EXISTS (
        SELECT 1 FROM "public"."memberships" m
        WHERE m."id" = "public"."member_profile_photos"."membership_id"
          AND m."country_id" = "public"."member_profile_photos"."country_id"
          AND m."person_id"::text = current_setting('app.current_person_id', true)
      )
    )
  );

-- 4. Least-privilege Grants & REVOKE DELETE for gitpronet_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "public"."member_profile_photos" TO "gitpronet_app";
    REVOKE DELETE ON
      "public"."memberships",
      "public"."membership_identifiers",
      "public"."membership_profiles",
      "public"."membership_entitlements",
      "public"."membership_history",
      "public"."membership_reviews",
      "public"."member_profile_photos"
    FROM "gitpronet_app";
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping Phase 6 privilege grant/revoke due to insufficient privileges';
END
$$;
