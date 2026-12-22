-- ============================================================================
-- Phase 4: Country, Location, Chapter & Coordinator Management Permissions
-- ============================================================================
-- Additive migration introducing fine-grained RBAC permissions for Phase 4
-- administration using existing `permission_definitions` and `role_permissions`.
-- Zero schema model changes are required because Phase 2 already provisioned
-- Country, CountryDomain, CountryConfiguration, PolicyVersion,
-- CountryPolicyVersion, Location, LocationClosure, Chapter, ChapterScope,
-- and CoordinatorAssignment.
-- ============================================================================

INSERT INTO "permission_definitions" ("id", "code", "name", "description", "category", "is_sensitive")
VALUES
  (gen_random_uuid(), 'country:read', 'Read Countries & Configurations', 'View authorized countries, configurations, domains, and policy versions', 'COUNTRY', false),
  (gen_random_uuid(), 'country:create', 'Create Countries', 'Register new countries in the global registry', 'COUNTRY', true),
  (gen_random_uuid(), 'country:lifecycle:manage', 'Manage Country Lifecycle', 'Activate or deactivate countries after dependency verification', 'COUNTRY', true),
  (gen_random_uuid(), 'location:read', 'Read Geographic Locations', 'View authorized geographic locations, children, descendants, and trees', 'LOCATION', false),
  (gen_random_uuid(), 'location:manage', 'Manage Geographic Locations', 'Create, update, move, and deactivate geographic locations within country', 'LOCATION', false),
  (gen_random_uuid(), 'chapter:read', 'Read Chapters & Scopes', 'View chapters and chapter-location scopes within authorized scope', 'CHAPTER', false),
  (gen_random_uuid(), 'chapter:manage', 'Manage Chapters & Scopes', 'Create, update, activate/deactivate chapters and assign scopes', 'CHAPTER', false),
  (gen_random_uuid(), 'coordinator:read', 'Read Coordinator Assignments', 'View coordinator assignments within authorized country or locality scope', 'COORDINATION', false),
  (gen_random_uuid(), 'coordinator:manage', 'Manage Coordinator Assignments', 'Create, update, handover, and revoke coordinator assignments', 'COORDINATION', true)
ON CONFLICT ("code") DO UPDATE
SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "is_sensitive" = EXCLUDED."is_sensitive";

-- Grant global role-permission mappings idempotently
WITH mappings ("role_code", "perm_code") AS (
  VALUES
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'country:read'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'country:create'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'country:lifecycle:manage'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'location:read'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'location:manage'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'chapter:read'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'chapter:manage'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'coordinator:read'),
    ('GLOBAL_ADMIN'::"SystemRoleCode", 'coordinator:manage'),

    ('COUNTRY_ADMIN'::"SystemRoleCode", 'country:read'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'location:read'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'location:manage'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'chapter:read'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'chapter:manage'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'coordinator:read'),
    ('COUNTRY_ADMIN'::"SystemRoleCode", 'coordinator:manage'),

    ('LOCAL_COORDINATOR'::"SystemRoleCode", 'country:read'),
    ('LOCAL_COORDINATOR'::"SystemRoleCode", 'location:read'),
    ('LOCAL_COORDINATOR'::"SystemRoleCode", 'chapter:read'),
    ('LOCAL_COORDINATOR'::"SystemRoleCode", 'coordinator:read'),

    ('FINANCE_OFFICER'::"SystemRoleCode", 'country:read'),
    ('FINANCE_APPROVER'::"SystemRoleCode", 'country:read')
)
INSERT INTO "role_permissions" ("id", "role_code", "permission_id", "country_id")
SELECT
  gen_random_uuid(),
  m."role_code",
  pd."id",
  NULL
FROM mappings m
JOIN "permission_definitions" pd ON pd."code" = m."perm_code"
WHERE NOT EXISTS (
  SELECT 1
  FROM "role_permissions" rp
  WHERE rp."role_code" = m."role_code"
    AND rp."permission_id" = pd."id"
    AND rp."country_id" IS NULL
);

-- Allow gitpronet_app to maintain derived closure rows during location subtree moves
-- and replace chapter_scopes via PUT /api/v1/chapters/:chapterId/scopes.
-- Core entities (countries, locations, chapters, coordinator_assignments, audit_events, ledger)
-- remain strictly non-deletable for gitpronet_app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    GRANT DELETE ON "location_closures", "chapter_scopes" TO "gitpronet_app";
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping Phase 4 table grant update due to insufficient privileges';
END
$$;
