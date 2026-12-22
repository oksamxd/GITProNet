-- ============================================================================
-- Phase 4 Security Remediation:
-- Harden location_closures Trigger Execution & Chapter Scope RLS Enforcement
-- ============================================================================
-- Addresses two HIGH-severity privilege gaps exposed by direct SQL testing:
-- 1. fn_locations_sync_closure() previously ran as SECURITY INVOKER, which
--    forced granting DELETE ON "location_closures" TO "gitpronet_app". Without
--    RLS or direct-SQL blocks, gitpronet_app could directly delete arbitrary
--    closure rows across countries.
--    Fix: convert fn_locations_sync_closure() (and fn_locations_prevent_cycle())
--    to SECURITY DEFINER with locked search_path = public, pg_temp, REVOKE
--    direct INSERT/UPDATE/DELETE on "location_closures" from "gitpronet_app",
--    and enable country-scoped SELECT RLS on "location_closures".
-- 2. "chapter_scopes" previously had DELETE granted to "gitpronet_app" without
--    PostgreSQL RLS enabled, allowing direct cross-country or unauthorized-role
--    deletes.
--    Fix: enable RLS on "chapter_scopes" with fail-closed country-scoped SELECT
--    and GLOBAL_ADMIN / same-country COUNTRY_ADMIN write policies.
-- ============================================================================

CREATE OR REPLACE FUNCTION "public"."fn_locations_prevent_cycle"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_curr UUID;
  v_parent_country UUID;
BEGIN
  IF NEW."parent_id" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW."parent_id" = NEW."id" THEN
    RAISE EXCEPTION 'Location cannot reference itself as parent (id=%)', NEW."id";
  END IF;

  SELECT "country_id" INTO v_parent_country
  FROM "public"."locations"
  WHERE "id" = NEW."parent_id";

  IF v_parent_country IS NULL THEN
    RAISE EXCEPTION 'Parent location % does not exist', NEW."parent_id";
  END IF;

  IF v_parent_country <> NEW."country_id" THEN
    RAISE EXCEPTION 'Parent location % belongs to a different country', NEW."parent_id";
  END IF;

  v_curr := NEW."parent_id";
  WHILE v_curr IS NOT NULL LOOP
    IF v_curr = NEW."id" THEN
      RAISE EXCEPTION 'Circular geographic hierarchy detected for location %', NEW."id";
    END IF;
    SELECT "parent_id" INTO v_curr FROM "public"."locations" WHERE "id" = v_curr;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_locations_sync_closure"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "public"."location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
    VALUES (NEW."country_id", NEW."id", NEW."id", 0)
    ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;

    IF NEW."parent_id" IS NOT NULL THEN
      INSERT INTO "public"."location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
      SELECT NEW."country_id", lc."ancestor_id", NEW."id", lc."depth" + 1
      FROM "public"."location_closures" lc
      WHERE lc."descendant_id" = NEW."parent_id"
      ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (OLD."parent_id" IS DISTINCT FROM NEW."parent_id") THEN
    DELETE FROM "public"."location_closures" lc
    WHERE lc."descendant_id" IN (
      SELECT sub."descendant_id"
      FROM "public"."location_closures" sub
      WHERE sub."ancestor_id" = NEW."id"
    )
    AND lc."ancestor_id" NOT IN (
      SELECT sub."descendant_id"
      FROM "public"."location_closures" sub
      WHERE sub."ancestor_id" = NEW."id"
    );

    IF NEW."parent_id" IS NOT NULL THEN
      INSERT INTO "public"."location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
      SELECT NEW."country_id", anc."ancestor_id", desc_sub."descendant_id", anc."depth" + desc_sub."depth" + 1
      FROM "public"."location_closures" anc
      CROSS JOIN "public"."location_closures" desc_sub
      WHERE anc."descendant_id" = NEW."parent_id"
        AND desc_sub."ancestor_id" = NEW."id"
      ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Revoke direct write privileges on derived location_closures from gitpronet_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    REVOKE INSERT, UPDATE, DELETE ON "public"."location_closures" FROM "gitpronet_app";
    GRANT SELECT ON "public"."location_closures" TO "gitpronet_app";
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping location_closures privilege revocation due to insufficient privileges';
END
$$;

-- Enable fail-closed SELECT RLS on location_closures
ALTER TABLE "public"."location_closures" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_location_closures_country_select" ON "public"."location_closures";
CREATE POLICY "rls_location_closures_country_select"
  ON "public"."location_closures"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

-- Enable fail-closed country & role-scoped RLS on chapter_scopes
ALTER TABLE "public"."chapter_scopes" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_chapter_scopes_country_select" ON "public"."chapter_scopes";
CREATE POLICY "rls_chapter_scopes_country_select"
  ON "public"."chapter_scopes"
  FOR SELECT
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

DROP POLICY IF EXISTS "rls_chapter_scopes_admin_insert" ON "public"."chapter_scopes";
CREATE POLICY "rls_chapter_scopes_admin_insert"
  ON "public"."chapter_scopes"
  FOR INSERT
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

DROP POLICY IF EXISTS "rls_chapter_scopes_admin_update" ON "public"."chapter_scopes";
CREATE POLICY "rls_chapter_scopes_admin_update"
  ON "public"."chapter_scopes"
  FOR UPDATE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

DROP POLICY IF EXISTS "rls_chapter_scopes_admin_delete" ON "public"."chapter_scopes";
CREATE POLICY "rls_chapter_scopes_admin_delete"
  ON "public"."chapter_scopes"
  FOR DELETE
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR (
      current_setting('app.current_role', true) = 'COUNTRY_ADMIN'
      AND "country_id" IS NOT NULL
      AND "country_id"::text = current_setting('app.current_country_id', true)
    )
  );
