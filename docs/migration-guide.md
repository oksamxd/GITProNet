# Database Migration Guide & Plan

## Migration Policy

- All migrations under `apps/api/prisma/migrations/` are strictly **additive**.
- Existing migrations are never edited, squashed, or overwritten.
- Production deployments must use `pnpm prisma:migrate:deploy` (never `prisma migrate reset` or `prisma db push`).

## Migration History & Plan

### 1. `20261202000001_phase1_worker_heartbeat` (Phase 1 — Preserved)

- **Tables Created**: `worker_heartbeats`
- **Purpose**: Worker process liveness tracking for `GET /api/v1/health/worker`.

### 2. `20261205000001_phase2_core_schema` (Phase 2 — Core Schema DDL)

- **Enums Created**: 35 domain enumerations (`ContactType`, `CountryStatus`, `LocationLevel`, `SystemRoleCode`, `MembershipType`, `ProfessionalGroup`, `RegistrationStatus`, `FundingStatus`, `FinancialPurpose`, `SupportCaseStatus`, `OutboxStatus`, etc.).
- **Tables Created (70 new domain tables across Modules A–M)**:
  - **Module A**: `persons`, `contacts`, `auth_identities`, `contact_ownership_history`
  - **Module B**: `countries`, `country_domains`, `country_configurations`, `country_policy_versions`
  - **Module C**: `locations`, `location_closures`, `chapters`, `chapter_scopes`, `coordinator_assignments`
  - **Module D**: `permission_definitions`, `role_permissions`, `role_assignments`
  - **Module E**: `memberships`, `membership_identifiers`, `membership_profiles`, `membership_entitlements`, `membership_reviews`, `membership_history`
  - **Module F**: `policy_versions`, `fee_schedules`, `membership_terms`, `terms_acceptances`, `consent_events`
  - **Module G**: `inclusion_categories`, `inclusion_declarations`
  - **Module H**: `sponsor_profiles`, `sponsorship_campaigns`, `sponsorship_blocks`, `sponsorship_restrictions`, `sponsorship_preferences`
  - **Module I**: `payment_orders`, `payment_attempts`, `payments`, `refunds`, `disputes`, `receipts`, `financial_accounts`, `journals`, `journal_lines`, `reconciliation_records`
  - **Module J**: `allocation_batches`, `funding_commitments`, `allocation_reservations`, `funding_allocations`, `allocation_reviews`
  - **Module K**: `advisory_boards`, `advisory_seats`, `nominations`, `candidate_consents`, `appointments`
  - **Module L**: `notifications`, `notification_preferences`, `recipient_deliveries`, `announcements`, `announcement_audiences`, `support_cases`, `case_events`, `case_comments`, `attachments`
  - **Module M**: `audit_events`, `outbox_events`, `background_jobs`, `webhook_inbox`, `import_jobs`, `import_job_rows`, `export_jobs`
- **Relationships & Indexes**: Explicit foreign keys (`ON DELETE RESTRICT` across domain tables, `ON DELETE CASCADE` on `location_closures`), composite `(country_id, id)` uniqueness keys and composite FKs, and indexes on `country_id`, status columns, timestamps, and lookup keys.
- **Rollback Considerations**: In non-production environments prior to live data ingestion, take a `pg_dump` backup before deploying; rollback requires restoring the pre-migration backup rather than running destructive `DROP` scripts in production.

### 3. `20261205000002_phase2_constraints_triggers_rls` (Phase 2 — Integrity, Triggers & RLS)

- **Check Constraints**:
  - `chk_contacts_phone_e164`, `chk_countries_iso_code`, `chk_countries_iso_currency`
  - `chk_locations_no_self_parent`, `chk_location_closures_depth_nonnegative`
  - `chk_role_assignments_country_scope`, `chk_role_assignments_location_requires_country`, `chk_role_assignments_chapter_requires_country`
  - `chk_fee_schedules_amount_nonnegative`, `chk_fee_schedules_iso_currency`
  - `chk_sponsorship_blocks_slot_count` (`100, 200, 500, 1000`), `chk_sponsorship_blocks_unit_fee_nonnegative`, `chk_sponsorship_blocks_total_matches`, `chk_sponsorship_blocks_iso_currency`
  - `chk_payment_orders_*`, `chk_payments_*`, `chk_refunds_*`, `chk_disputes_*`, `chk_receipts_*`, `chk_journal_lines_*`, `chk_reconciliation_*`
  - `chk_funding_commitments_amount_positive`, `chk_funding_commitments_iso_currency`, `chk_funding_commitments_source_match`
  - `chk_advisory_boards_seat_count_positive`, `chk_advisory_seats_number_positive`, `chk_appointments_term_valid`, `chk_appointments_resigned_valid`
- **Partial Unique Indexes**:
  - `uq_contacts_active_verified`, `uq_country_configurations_current`, `uq_role_permissions_global`, `uq_membership_profiles_current`
  - `uq_funding_commitments_live_entitlement`, `uq_allocation_reservations_active_entitlement`, `uq_funding_allocations_active_entitlement`
  - `uq_appointments_active_seat`, `uq_outbox_events_dedup`, `uq_background_jobs_dedup`
- **Triggers & Functions**:
  - `trg_locations_prevent_cycle` + `trg_locations_sync_closure`
  - `trg_membership_identifiers_immutable`
  - `trg_inclusion_declarations_validate_categories`
  - `trg_fee_schedules_preserve_approved`
  - `trg_payments_protect_immutable`, `trg_receipts_immutable`, `trg_journals_immutable`, `trg_journal_lines_immutable`
  - `trg_journal_lines_balanced` (`DEFERRABLE INITIALLY DEFERRED` constraint trigger)
  - `trg_funding_allocations_capacity_guard`, `trg_allocation_reservations_capacity_guard` (`FOR UPDATE` block lock)
  - `trg_advisory_seats_within_limit`, `trg_appointments_no_overlap`
  - `trg_audit_events_immutable`
- **RLS & Role Foundation**: Enables RLS and creates session-variable policies on 7 core sensitive/country-scoped tables; provisions `gitpronet_app` when privileges permit.
- **Rollback Considerations**: All functions, triggers, policies, and constraints are isolated in migration `000002` and can be cleanly dropped in reverse order via a forward corrective migration if a rule needs adjustment, without touching table data.

### 4. `20261210000001_phase3_auth_rls_runtime` (Phase 3 — Auth Sessions, OIDC Transactions & Runtime RLS)

- **Tables Created**:
  - `auth_sessions` (`AuthSession`): Revocable server-side sessions storing only `token_hash` and `csrf_token_hash`, `active_country_id`, expiry/revocation metadata, and `chk_auth_sessions_expiry_valid`.
  - `oidc_auth_transactions` (`OidcAuthTransaction`): Single-use OIDC PKCE/state/nonce/browser-binding transactions with AES-256-GCM encrypted verifier/nonce payload and `chk_oidc_auth_transactions_expiry_valid`.
- **Security & RLS Updates**:
  - Replaced `rls_audit_events_country_isolation` on `audit_events` with separate `rls_audit_events_country_select` (`FOR SELECT`, blocking non-`GLOBAL_ADMIN` reads of global `country_id IS NULL` audit events) and `rls_audit_events_country_insert` (`FOR INSERT`, permitting transaction-local `app.audit_write_system = 'true'` for system security event writes).
  - Altered `gitpronet_app` to `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, granted `SELECT, INSERT, UPDATE` on all tables (plus `DELETE` on short-lived `oidc_auth_transactions` cleanup), kept `DELETE` revoked on immutable tables and `auth_sessions`, and added `ALTER DEFAULT PRIVILEGES`.
- **Rollback Considerations**: Dropping `auth_sessions` or `oidc_auth_transactions` in production invalidates all active login flows and sessions; apply forward-only corrective migrations and back up via `pg_dump` before deploying.

### 5. `20261220000001_phase3_1_security_remediation` (Phase 3.1 — Self-Scoped Membership Country Discovery)

- **RLS Policy Added**:
  - `rls_memberships_self_person_select` (`FOR SELECT`) on `memberships`: Allows read-only discovery of a person's own active membership countries **only** when `app.current_role = 'SELF_COUNTRY_DISCOVERY'` and non-empty `app.current_person_id = "person_id"::text`.
- **Rollback Considerations**: Can be safely dropped via `DROP POLICY IF EXISTS "rls_memberships_self_person_select" ON "memberships"` without data loss if replaced by an alternative membership-discovery mechanism.

### 6. `20261220000002_phase4_country_location_permissions` (Phase 4 — Country, Location, Chapter & Coordinator Permissions & Grants)

- **Permissions & Role Mappings Upserted**:
  - Added `country:read`, `country:create`, `country:lifecycle:manage`, `location:read`, `location:manage`, `chapter:read`, `chapter:manage`, `coordinator:read`, and `coordinator:manage` to `permission_definitions`.
  - Mapped operational read/manage permissions cleanly across `GLOBAL_ADMIN`, `COUNTRY_ADMIN`, `LOCAL_COORDINATOR` (read-only within assigned locality/chapters), `FINANCE_OFFICER`, and `FINANCE_APPROVER`.
- **Least-Privilege Runtime Grants (`gitpronet_app`)**:
  - Granted `DELETE` on `location_closures` (required by `trg_locations_sync_closure` during location subtree moves) and `chapter_scopes` (required when replacing chapter scopes via `PUT /api/v1/chapters/:chapterId/scopes`), leaving all ledger, financial, audit, membership, and core tables non-deletable by `gitpronet_app`. _(Subsequently hardened in migration `20261220000003_phase4_delete_and_rls_hardening`.)_
- **Rollback Considerations**: Permissions can be removed via a forward corrective migration deleting the Phase 4 permission codes, and `REVOKE DELETE ON "location_closures", "chapter_scopes" FROM "gitpronet_app"` reverts runtime delete scope without altering historical rows.

### 7. `20261220000003_phase4_delete_and_rls_hardening` (Phase 4 Security Remediation — `location_closures` Trigger Privilege & `chapter_scopes` RLS)

- **Trigger & Privilege Hardening**:
  - Converted `fn_locations_prevent_cycle()` and `fn_locations_sync_closure()` to `SECURITY DEFINER SET search_path = public, pg_temp` so closure sync runs under trigger owner privileges during `locations` mutations.
  - Revoked direct `INSERT, UPDATE, DELETE` on `location_closures` from `gitpronet_app` (retaining `SELECT` only).
- **PostgreSQL RLS Additions**:
  - Enabled RLS on `location_closures` (`rls_location_closures_country_select` for country-scoped reads) and `chapter_scopes` (`rls_chapter_scopes_country_select`, `rls_chapter_scopes_admin_insert`, `rls_chapter_scopes_admin_update`, `rls_chapter_scopes_admin_delete` restricted to `GLOBAL_ADMIN` or same-country `COUNTRY_ADMIN`).
- **Rollback Considerations**: Corrective forward migration can re-adjust trigger attributes or policies without altering existing geographic closure or chapter scope rows.

### 8. `20261221000001_phase5_registration_onboarding` (Phase 5 — Resumable Registration & Member Onboarding)

- **Tables & Enums Created**:
  - Enums: `RegistrationApplicationStatus`, `RegistrationDocumentUploadStatus`, `RegistrationDocumentScanStatus`, `RegistrationReviewDecision`.
  - Tables: `registration_applications`, `registration_requirement_snapshots`, `registration_documents`, `registration_consents`, `registration_status_history`, `registration_reviews`, `registration_contact_verifications`.
- **Constraints, Triggers & RLS**:
  - Partial unique index `uq_reg_applications_active_person_country` prevents concurrent duplicate non-terminal applications for the same `(person_id, country_id)`.
  - Append-only immutability triggers (`fn_reject_immutable_mutation`) protect `registration_requirement_snapshots`, `registration_consents`, and `registration_status_history`.
  - Composite `(country_id, id)` FKs prevent cross-country relationships.
  - PostgreSQL RLS enabled across all 7 tables under `gitpronet_app` (`NOBYPASSRLS`) with `SELF_ONBOARDING` ownership isolation and reviewer country-scope enforcement, plus `REVOKE DELETE` grants for `gitpronet_app`.
- **Permissions Added**: `registration:review:read` and `registration:review:decide` mapped across `GLOBAL_ADMIN`, `COUNTRY_ADMIN`, and `LOCAL_COORDINATOR` (read-only).
- **Rollback Considerations**: Additive migration preserves all Phase 1–4 tables and historical records; rollback requires a corrective forward migration deprecating Phase 5 tables after archiving onboarding history.

### 9. `20261221000002_phase5_review_pending_rls` (Phase 5 — Least-Privilege Split RLS on `registration_reviews`)

- **Policies Replaced**: Splits `rls_reg_reviews_access` into operation-specific `SELECT` (`rls_reg_reviews_select`), `INSERT` (`rls_reg_reviews_insert`), and `UPDATE` (`rls_reg_reviews_admin_update`) policies so `SELF_ONBOARDING` applicants may only insert initial `PENDING` queue records (`reviewer_person_id IS NULL`) upon application submission while updates/decisions remain strictly restricted to `GLOBAL_ADMIN` or same-country `COUNTRY_ADMIN`.

### 10. `20261221000003_phase5_security_audit_hardening` (Phase 5 Audit Remediation — Consent/Review Immutability, Scoped Idempotency & RLS Hardening)

- **Index & Constraints**:
  - Replaces global `registration_applications_submission_idempotency_key_key` with `(person_id, submission_idempotency_key)` uniqueness so applicants cannot collide across tenants.
- **Immutability Triggers & Grants**:
  - Attaches `fn_registration_immutable_record` `BEFORE UPDATE OR DELETE` triggers on `consent_events`, `terms_acceptances`, and `registration_reviews`, and revokes `DELETE, UPDATE` on immutable consent, snapshot, history, and review tables from `gitpronet_app`.
- **RLS Tightening**:
  - Replaces `rls_reg_applications_access` (`WITH CHECK`) so `SELF_ONBOARDING` cannot set review/approval statuses (`APPROVED`, `REJECTED`, `UNDER_REVIEW`, `NEEDS_CORRECTION`) or `approval_membership_id`/`reviewed_by_person_id`, scopes `WORKER_SYSTEM` to `app.current_country_id`, tightens `rls_reg_documents_access` so `SELF_ONBOARDING` cannot mark `scan_status = 'CLEAN'`, drops `rls_reg_reviews_admin_update` (append-only), and enables `FORCE ROW LEVEL SECURITY` across all 7 Phase 5 tables.
- **Rollback Considerations**: Additive security hardening; policy adjustments require forward corrective migrations without touching historical audit/consent rows.
