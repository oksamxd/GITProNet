-- ============================================================================
-- Phase 2: Database Integrity Constraints, Partial Unique Indexes, Triggers,
-- Immutable Ledger Enforcement, Capacity Guards, and RLS Foundations
-- ============================================================================

-- 1. Global Identity & Country Constraints
ALTER TABLE "contacts"
  ADD CONSTRAINT "chk_contacts_phone_e164"
  CHECK ("contact_type" <> 'PHONE' OR "value_normalized" ~ '^\+[1-9][0-9]{1,14}$');

CREATE UNIQUE INDEX "uq_contacts_active_verified"
  ON "contacts" ("contact_type", "value_normalized")
  WHERE "verified_at" IS NOT NULL AND "released_at" IS NULL;

ALTER TABLE "countries"
  ADD CONSTRAINT "chk_countries_iso_code" CHECK ("code" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "chk_countries_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

CREATE UNIQUE INDEX "uq_country_configurations_current"
  ON "country_configurations" ("country_id")
  WHERE "is_current" = true;

-- 2. Geographic Location Hierarchy Integrity (Cycle Prevention + Closure Maintenance)
ALTER TABLE "locations"
  ADD CONSTRAINT "chk_locations_no_self_parent"
  CHECK ("parent_id" IS NULL OR "parent_id" <> "id");

ALTER TABLE "location_closures"
  ADD CONSTRAINT "chk_location_closures_depth_nonnegative"
  CHECK ("depth" >= 0);

CREATE OR REPLACE FUNCTION "fn_locations_prevent_cycle"()
RETURNS TRIGGER AS $$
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
  FROM "locations"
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
    SELECT "parent_id" INTO v_curr FROM "locations" WHERE "id" = v_curr;
  END LOOP;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_locations_prevent_cycle"
  BEFORE INSERT OR UPDATE OF "parent_id", "country_id" ON "locations"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_locations_prevent_cycle"();

CREATE OR REPLACE FUNCTION "fn_locations_sync_closure"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
    VALUES (NEW."country_id", NEW."id", NEW."id", 0)
    ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;

    IF NEW."parent_id" IS NOT NULL THEN
      INSERT INTO "location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
      SELECT NEW."country_id", lc."ancestor_id", NEW."id", lc."depth" + 1
      FROM "location_closures" lc
      WHERE lc."descendant_id" = NEW."parent_id"
      ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (OLD."parent_id" IS DISTINCT FROM NEW."parent_id") THEN
    -- Remove old ancestor links above the moved subtree
    DELETE FROM "location_closures" lc
    WHERE lc."descendant_id" IN (
      SELECT sub."descendant_id"
      FROM "location_closures" sub
      WHERE sub."ancestor_id" = NEW."id"
    )
    AND lc."ancestor_id" NOT IN (
      SELECT sub."descendant_id"
      FROM "location_closures" sub
      WHERE sub."ancestor_id" = NEW."id"
    );

    -- Re-attach moved subtree to new parent's ancestors
    IF NEW."parent_id" IS NOT NULL THEN
      INSERT INTO "location_closures" ("country_id", "ancestor_id", "descendant_id", "depth")
      SELECT NEW."country_id", anc."ancestor_id", desc_sub."descendant_id", anc."depth" + desc_sub."depth" + 1
      FROM "location_closures" anc
      CROSS JOIN "location_closures" desc_sub
      WHERE anc."descendant_id" = NEW."parent_id"
        AND desc_sub."ancestor_id" = NEW."id"
      ON CONFLICT ("ancestor_id", "descendant_id") DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_locations_sync_closure"
  AFTER INSERT OR UPDATE OF "parent_id" ON "locations"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_locations_sync_closure"();

-- 3. Roles and Permissions Constraints
ALTER TABLE "role_assignments"
  ADD CONSTRAINT "chk_role_assignments_country_scope"
  CHECK ("role_code" = 'GLOBAL_ADMIN' OR "country_id" IS NOT NULL),
  ADD CONSTRAINT "chk_role_assignments_location_requires_country"
  CHECK ("location_id" IS NULL OR "country_id" IS NOT NULL),
  ADD CONSTRAINT "chk_role_assignments_chapter_requires_country"
  CHECK ("chapter_id" IS NULL OR "country_id" IS NOT NULL);

CREATE UNIQUE INDEX "uq_role_permissions_global"
  ON "role_permissions" ("role_code", "permission_id")
  WHERE "country_id" IS NULL;

-- 4. Membership Identifiers Immutability & Profile Current Uniqueness
CREATE OR REPLACE FUNCTION "fn_membership_identifiers_immutable"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Membership identifiers are immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_membership_identifiers_immutable"
  BEFORE UPDATE OR DELETE ON "membership_identifiers"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_membership_identifiers_immutable"();

CREATE UNIQUE INDEX "uq_membership_profiles_current"
  ON "membership_profiles" ("membership_id")
  WHERE "is_current" = true;

-- 5. Inclusion Declarations Category/Subgroup Separation
CREATE OR REPLACE FUNCTION "fn_inclusion_declarations_validate_categories"()
RETURNS TRIGGER AS $$
DECLARE
  v_type "InclusionCategoryType";
BEGIN
  IF NEW."gender_category_id" IS NOT NULL THEN
    SELECT "category_type" INTO v_type FROM "inclusion_categories" WHERE "id" = NEW."gender_category_id";
    IF v_type IS DISTINCT FROM 'GENDER'::"InclusionCategoryType" THEN
      RAISE EXCEPTION 'gender_category_id must reference a GENDER inclusion category';
    END IF;
  END IF;

  IF NEW."community_category_id" IS NOT NULL THEN
    SELECT "category_type" INTO v_type FROM "inclusion_categories" WHERE "id" = NEW."community_category_id";
    IF v_type IS DISTINCT FROM 'COMMUNITY_CATEGORY'::"InclusionCategoryType" THEN
      RAISE EXCEPTION 'community_category_id must reference a COMMUNITY_CATEGORY inclusion category';
    END IF;
  END IF;

  IF NEW."community_subgroup_id" IS NOT NULL THEN
    SELECT "category_type" INTO v_type FROM "inclusion_categories" WHERE "id" = NEW."community_subgroup_id";
    IF v_type IS DISTINCT FROM 'COMMUNITY_SUBGROUP'::"InclusionCategoryType" THEN
      RAISE EXCEPTION 'community_subgroup_id must reference a COMMUNITY_SUBGROUP inclusion category';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_inclusion_declarations_validate_categories"
  BEFORE INSERT OR UPDATE ON "inclusion_declarations"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_inclusion_declarations_validate_categories"();

-- 6. Fee Schedules & Sponsorship Blocks Constraints
ALTER TABLE "fee_schedules"
  ADD CONSTRAINT "chk_fee_schedules_amount_nonnegative" CHECK ("amount_minor" >= 0),
  ADD CONSTRAINT "chk_fee_schedules_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

CREATE OR REPLACE FUNCTION "fn_fee_schedules_preserve_approved"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."approval_status" = 'APPROVED'::"ApprovalStatus" THEN
      RAISE EXCEPTION 'Approved fee schedules cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."approval_status" = 'APPROVED'::"ApprovalStatus" THEN
    IF NEW."amount_minor" IS DISTINCT FROM OLD."amount_minor"
       OR NEW."currency_code" IS DISTINCT FROM OLD."currency_code"
       OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
       OR NEW."membership_type" IS DISTINCT FROM OLD."membership_type"
       OR NEW."purpose" IS DISTINCT FROM OLD."purpose"
       OR NEW."renewal_frequency" IS DISTINCT FROM OLD."renewal_frequency"
       OR NEW."version_number" IS DISTINCT FROM OLD."version_number" THEN
      RAISE EXCEPTION 'Approved fee schedule pricing and terms are immutable; create a new version instead';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_fee_schedules_preserve_approved"
  BEFORE UPDATE OR DELETE ON "fee_schedules"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_fee_schedules_preserve_approved"();

ALTER TABLE "sponsorship_blocks"
  ADD CONSTRAINT "chk_sponsorship_blocks_slot_count" CHECK ("slot_count" IN (100, 200, 500, 1000)),
  ADD CONSTRAINT "chk_sponsorship_blocks_unit_fee_nonnegative" CHECK ("unit_fee_minor" >= 0),
  ADD CONSTRAINT "chk_sponsorship_blocks_total_matches" CHECK ("total_amount_minor" = ("slot_count"::BIGINT * "unit_fee_minor")),
  ADD CONSTRAINT "chk_sponsorship_blocks_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

-- 7. Financial Management Constraints & Immutable Ledger
ALTER TABLE "payment_orders"
  ADD CONSTRAINT "chk_payment_orders_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_payment_orders_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "chk_payment_orders_target_required" CHECK (
    "membership_entitlement_id" IS NOT NULL
    OR "sponsorship_block_id" IS NOT NULL
    OR "purpose" = 'COOPERATIVE_SHARE_CAPITAL'
  );

ALTER TABLE "payments"
  ADD CONSTRAINT "chk_payments_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_payments_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "refunds"
  ADD CONSTRAINT "chk_refunds_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_refunds_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "disputes"
  ADD CONSTRAINT "chk_disputes_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_disputes_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "receipts"
  ADD CONSTRAINT "chk_receipts_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_receipts_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "journal_lines"
  ADD CONSTRAINT "chk_journal_lines_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_journal_lines_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "reconciliation_records"
  ADD CONSTRAINT "chk_reconciliation_amounts_nonnegative" CHECK ("expected_amount_minor" >= 0 AND "settled_amount_minor" >= 0),
  ADD CONSTRAINT "chk_reconciliation_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$');

CREATE OR REPLACE FUNCTION "fn_payments_protect_immutable"()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Payments are immutable financial records and cannot be deleted';
  END IF;

  IF NEW."payment_order_id" IS DISTINCT FROM OLD."payment_order_id"
     OR NEW."country_id" IS DISTINCT FROM OLD."country_id"
     OR NEW."purpose" IS DISTINCT FROM OLD."purpose"
     OR NEW."provider" IS DISTINCT FROM OLD."provider"
     OR NEW."merchant_account_id" IS DISTINCT FROM OLD."merchant_account_id"
     OR NEW."provider_transaction_id" IS DISTINCT FROM OLD."provider_transaction_id"
     OR NEW."payment_reference" IS DISTINCT FROM OLD."payment_reference"
     OR NEW."amount_minor" IS DISTINCT FROM OLD."amount_minor"
     OR NEW."currency_code" IS DISTINCT FROM OLD."currency_code"
     OR NEW."captured_at" IS DISTINCT FROM OLD."captured_at" THEN
    RAISE EXCEPTION 'Core payment attributes are immutable; post a reversal journal or refund instead';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_payments_protect_immutable"
  BEFORE UPDATE OR DELETE ON "payments"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_payments_protect_immutable"();

CREATE OR REPLACE FUNCTION "fn_strictly_immutable_financial_record"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Financial ledger table % is immutable; create a reversal entry instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_receipts_immutable"
  BEFORE UPDATE OR DELETE ON "receipts"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_strictly_immutable_financial_record"();

CREATE TRIGGER "trg_journals_immutable"
  BEFORE UPDATE OR DELETE ON "journals"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_strictly_immutable_financial_record"();

CREATE TRIGGER "trg_journal_lines_immutable"
  BEFORE UPDATE OR DELETE ON "journal_lines"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_strictly_immutable_financial_record"();

CREATE OR REPLACE FUNCTION "fn_verify_journal_balanced"()
RETURNS TRIGGER AS $$
DECLARE
  v_debit_sum BIGINT;
  v_credit_sum BIGINT;
  v_line_count INT;
  v_currency_count INT;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN "entry_side" = 'DEBIT' THEN "amount_minor" ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN "entry_side" = 'CREDIT' THEN "amount_minor" ELSE 0 END), 0),
    COUNT(*),
    COUNT(DISTINCT "currency_code")
  INTO v_debit_sum, v_credit_sum, v_line_count, v_currency_count
  FROM "journal_lines"
  WHERE "journal_id" = NEW."journal_id";

  IF v_line_count < 2 THEN
    RAISE EXCEPTION 'Journal % must have at least 2 journal lines', NEW."journal_id";
  END IF;

  IF v_currency_count <> 1 THEN
    RAISE EXCEPTION 'Journal % must use a single currency across all lines', NEW."journal_id";
  END IF;

  IF v_debit_sum <> v_credit_sum THEN
    RAISE EXCEPTION 'Journal % is unbalanced (debits=%, credits=%)', NEW."journal_id", v_debit_sum, v_credit_sum;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "trg_journal_lines_balanced"
  AFTER INSERT ON "journal_lines"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION "fn_verify_journal_balanced"();

-- 8. Sponsorship Allocation Uniqueness & Capacity Guard
ALTER TABLE "funding_commitments"
  ADD CONSTRAINT "chk_funding_commitments_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "chk_funding_commitments_iso_currency" CHECK ("currency_code" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "chk_funding_commitments_source_match" CHECK (
    ("funding_source_type" = 'SELF_PAYMENT' AND "payment_id" IS NOT NULL AND "sponsorship_block_id" IS NULL)
    OR ("funding_source_type" = 'SPONSORSHIP' AND "sponsorship_block_id" IS NOT NULL)
  );

CREATE UNIQUE INDEX "uq_funding_commitments_live_entitlement"
  ON "funding_commitments" ("membership_entitlement_id")
  WHERE "status" = 'LIVE';

CREATE UNIQUE INDEX "uq_allocation_reservations_active_entitlement"
  ON "allocation_reservations" ("membership_entitlement_id")
  WHERE "status" = 'RESERVED';

CREATE UNIQUE INDEX "uq_funding_allocations_active_entitlement"
  ON "funding_allocations" ("membership_entitlement_id")
  WHERE "allocation_status" = 'ACTIVE';

CREATE OR REPLACE FUNCTION "fn_sponsorship_block_capacity_guard"()
RETURNS TRIGGER AS $$
DECLARE
  v_slot_count INT;
  v_funding_status "FundingStatus";
  v_active_allocations INT;
  v_active_reservations INT;
  v_is_consuming BOOLEAN := false;
BEGIN
  IF TG_TABLE_NAME = 'funding_allocations' THEN
    v_is_consuming := (NEW."allocation_status" = 'ACTIVE'::"FundingAllocationStatus");
  ELSIF TG_TABLE_NAME = 'allocation_reservations' THEN
    v_is_consuming := (NEW."status" = 'RESERVED'::"AllocationReservationStatus");
  END IF;

  IF NOT v_is_consuming THEN
    RETURN NEW;
  END IF;

  SELECT "slot_count", "funding_status"
  INTO v_slot_count, v_funding_status
  FROM "sponsorship_blocks"
  WHERE "id" = NEW."sponsorship_block_id"
  FOR UPDATE;

  IF v_slot_count IS NULL THEN
    RAISE EXCEPTION 'Sponsorship block % not found', NEW."sponsorship_block_id";
  END IF;

  IF v_funding_status <> 'SPONSORED'::"FundingStatus" THEN
    RAISE EXCEPTION 'Cannot allocate from unconfirmed sponsorship block % (status=%)', NEW."sponsorship_block_id", v_funding_status;
  END IF;

  SELECT COUNT(*) INTO v_active_allocations
  FROM "funding_allocations"
  WHERE "sponsorship_block_id" = NEW."sponsorship_block_id"
    AND "allocation_status" = 'ACTIVE'::"FundingAllocationStatus"
    AND (TG_TABLE_NAME <> 'funding_allocations' OR "id" <> NEW."id");

  SELECT COUNT(*) INTO v_active_reservations
  FROM "allocation_reservations"
  WHERE "sponsorship_block_id" = NEW."sponsorship_block_id"
    AND "status" = 'RESERVED'::"AllocationReservationStatus"
    AND "expires_at" > NOW()
    AND (TG_TABLE_NAME <> 'allocation_reservations' OR "id" <> NEW."id");

  IF (v_active_allocations + v_active_reservations + 1) > v_slot_count THEN
    RAISE EXCEPTION 'Sponsorship block % capacity exceeded (slots=%, used=%)',
      NEW."sponsorship_block_id", v_slot_count, (v_active_allocations + v_active_reservations);
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_funding_allocations_capacity_guard"
  BEFORE INSERT OR UPDATE ON "funding_allocations"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_sponsorship_block_capacity_guard"();

CREATE TRIGGER "trg_allocation_reservations_capacity_guard"
  BEFORE INSERT OR UPDATE ON "allocation_reservations"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_sponsorship_block_capacity_guard"();

-- 9. Advisory Board Seat Limits & Non-Overlapping Seat Occupancy
ALTER TABLE "advisory_boards"
  ADD CONSTRAINT "chk_advisory_boards_seat_count_positive" CHECK ("configured_seat_count" > 0);

ALTER TABLE "advisory_seats"
  ADD CONSTRAINT "chk_advisory_seats_number_positive" CHECK ("seat_number" >= 1);

CREATE OR REPLACE FUNCTION "fn_advisory_seats_within_limit"()
RETURNS TRIGGER AS $$
DECLARE
  v_max_seats INT;
BEGIN
  SELECT "configured_seat_count" INTO v_max_seats
  FROM "advisory_boards"
  WHERE "id" = NEW."advisory_board_id";

  IF v_max_seats IS NULL OR NEW."seat_number" > v_max_seats THEN
    RAISE EXCEPTION 'Advisory seat number % exceeds board configured_seat_count (%)',
      NEW."seat_number", v_max_seats;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_advisory_seats_within_limit"
  BEFORE INSERT OR UPDATE ON "advisory_seats"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_advisory_seats_within_limit"();

ALTER TABLE "appointments"
  ADD CONSTRAINT "chk_appointments_term_valid" CHECK ("term_end" > "term_start"),
  ADD CONSTRAINT "chk_appointments_resigned_valid" CHECK ("resigned_at" IS NULL OR "resigned_at" >= "term_start");

CREATE UNIQUE INDEX "uq_appointments_active_seat"
  ON "appointments" ("advisory_seat_id")
  WHERE "status" = 'ACTIVE';

CREATE OR REPLACE FUNCTION "fn_appointments_no_overlap"()
RETURNS TRIGGER AS $$
DECLARE
  v_new_end TIMESTAMPTZ;
  v_conflict_id UUID;
BEGIN
  IF NEW."status" = 'REVOKED'::"AppointmentStatus" THEN
    RETURN NEW;
  END IF;

  v_new_end := COALESCE(NEW."resigned_at", NEW."term_end");

  SELECT "id" INTO v_conflict_id
  FROM "appointments"
  WHERE "advisory_seat_id" = NEW."advisory_seat_id"
    AND "id" <> NEW."id"
    AND "status" <> 'REVOKED'::"AppointmentStatus"
    AND tstzrange("term_start", COALESCE("resigned_at", "term_end"), '[)')
        && tstzrange(NEW."term_start", v_new_end, '[)')
  LIMIT 1;

  IF v_conflict_id IS NOT NULL THEN
    RAISE EXCEPTION 'Advisory seat % already has an overlapping appointment (%)',
      NEW."advisory_seat_id", v_conflict_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_appointments_no_overlap"
  BEFORE INSERT OR UPDATE ON "appointments"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_appointments_no_overlap"();

-- 10. Audit Immutability & Outbox / Job Deduplication
CREATE OR REPLACE FUNCTION "fn_audit_events_immutable"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are strictly immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_audit_events_immutable"
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW
  EXECUTE FUNCTION "fn_audit_events_immutable"();

CREATE UNIQUE INDEX "uq_outbox_events_dedup"
  ON "outbox_events" ("aggregate_type", "aggregate_id", "event_type", "dedup_key")
  WHERE "dedup_key" IS NOT NULL;

CREATE UNIQUE INDEX "uq_background_jobs_dedup"
  ON "background_jobs" ("job_type", "dedup_key")
  WHERE "dedup_key" IS NOT NULL;

-- 11. Row-Level Security (RLS) Policies & Least-Privilege Role Foundation
-- Note: RLS policies are enforced for non-superuser, NOBYPASSRLS application roles
-- when transaction-local settings (app.current_country_id, app.current_role,
-- app.allow_sensitive_inclusion) are set by the API request context (Phase 3+).

ALTER TABLE "inclusion_declarations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_inclusion_declarations_country_and_privilege"
  ON "inclusion_declarations"
  USING (
    current_setting('app.allow_sensitive_inclusion', true) = 'true'
    AND (
      current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
      OR "country_id"::text = current_setting('app.current_country_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.allow_sensitive_inclusion', true) = 'true'
    AND (
      current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
      OR "country_id"::text = current_setting('app.current_country_id', true)
    )
  );

ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_memberships_country_isolation"
  ON "memberships"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_payments_country_isolation"
  ON "payments"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

ALTER TABLE "journals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_journals_country_isolation"
  ON "journals"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

ALTER TABLE "journal_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_journal_lines_country_isolation"
  ON "journal_lines"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_audit_events_country_isolation"
  ON "audit_events"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id" IS NULL
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id" IS NULL
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

ALTER TABLE "support_cases" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rls_support_cases_country_isolation"
  ON "support_cases"
  USING (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  )
  WITH CHECK (
    current_setting('app.current_role', true) = 'GLOBAL_ADMIN'
    OR "country_id"::text = current_setting('app.current_country_id', true)
  );

-- Provision least-privilege non-superuser role when running with sufficient privileges
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gitpronet_app') THEN
    CREATE ROLE "gitpronet_app" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  GRANT USAGE ON SCHEMA public TO "gitpronet_app";
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO "gitpronet_app";
  -- Explicitly ensure no DELETE privileges on immutable audit and financial tables
  REVOKE DELETE ON "audit_events", "journals", "journal_lines", "payments", "receipts", "membership_identifiers" FROM "gitpronet_app";
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping gitpronet_app role creation due to insufficient privileges';
END
$$;
