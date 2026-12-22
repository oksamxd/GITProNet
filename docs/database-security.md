# Database Security Foundations

## Implemented Database Controls (Phase 2 & Phase 3)

1. **Country-Scoped Composite Foreign Keys**: Prevents cross-country entity linkage at the PostgreSQL constraint layer across all country-owned tables.
2. **Restricted Inclusion Declarations (`inclusion_declarations`)**:
   - Stored in a dedicated table isolated from `membership_profiles`.
   - Category/subgroup type validation trigger (`trg_inclusion_declarations_validate_categories`) ensures `community_subgroup_id` cannot be stored in `community_category_id`.
   - Row-Level Security policy `rls_inclusion_declarations_country_and_privilege` requires `app.allow_sensitive_inclusion = 'true'` AND matching country or `GLOBAL_ADMIN`.
   - Application layer (`AuthorizationService` + `RbacGuard` + `@RequireSensitiveInclusion()`) enables `app.allow_sensitive_inclusion = 'true'` **only** when the user explicitly holds the `inclusion:read_restricted` permission in the database.
3. **Immutable Financial Ledger & Audit History**:
   - `audit_events` enforces `BEFORE UPDATE OR DELETE` trigger `trg_audit_events_immutable`.
   - `journals`, `journal_lines`, and `receipts` enforce `BEFORE UPDATE OR DELETE` trigger `fn_strictly_immutable_financial_record()`.
   - `payments` blocks `DELETE` and blocks `UPDATE` on core transaction fields.
   - `fee_schedules` prevents price/term mutations after `approval_status = 'APPROVED'`.
   - `membership_identifiers` blocks all `UPDATE` and `DELETE` operations.
4. **Tightened Audit RLS Policy (Phase 3)**:
   - Migration `20261210000001_phase3_auth_rls_runtime` replaced `rls_audit_events_country_isolation` with separate `rls_audit_events_country_select` (`FOR SELECT`) and `rls_audit_events_country_insert` (`FOR INSERT`) policies so global (`country_id IS NULL`) audit rows are readable **only** when `app.current_role = 'GLOBAL_ADMIN'`. Pre-auth/system writes with `country_id IS NULL` use `createMany` (no `RETURNING *`) with transaction-local `app.audit_write_system = 'true'`.
5. **Least-Privilege Runtime Role (`gitpronet_app`)**:
   - Provisioned with `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, `ALTER DEFAULT PRIVILEGES` for future tables, and `DELETE` explicitly revoked on `audit_events`, `journals`, `journal_lines`, `payments`, `receipts`, `membership_identifiers`, and `auth_sessions`.
   - Separate credentials should be configured via `DATABASE_MIGRATION_URL` (schema migrations) vs `DATABASE_URL` (normal API/worker runtime).
6. **Transaction-Scoped RLS Context (`PrismaService.runInContext` & `runForPersonCountryDiscovery`)**:
   - All RLS-protected queries execute inside `prisma.$transaction(...)` after validating a `NOBYPASSRLS` effective role and running parameterized `SELECT set_config(..., true)` for `app.current_country_id`, `app.current_person_id`, `app.current_role`, `app.allow_sensitive_inclusion`, and `app.audit_write_system`.
   - In production, `PrismaService.onModuleInit()` refuses to start if `DATABASE_URL` connects as a superuser or `BYPASSRLS` role.
   - Pre-country membership discovery uses `runForPersonCountryDiscovery(personId, ...)`, backed by PostgreSQL read-only policy `rls_memberships_self_person_select` (`20261220000001_phase3_1_security_remediation`), strictly limiting visibility to `person_id = current_setting('app.current_person_id', true)`.
7. **Worker Execution Context**: `WorkerRunner.start()` calls `verifyRuntimeRolePrivileges()` (blocking `rolsuper`/`rolbypassrls` in `production`), and `WorkerRunner.runWithExecutionContext()` requires an explicit validated country/role context, switches to `gitpronet_app` in non-production, re-verifies `NOT rolsuper && NOT rolbypassrls` post-switch, and clears `app.current_person_id` before accessing RLS-protected tables.
8. **Frontend Isolation**: `apps/web` has no Prisma dependency or `DATABASE_URL` access and communicates solely through `apps/api`.

## RLS Table Coverage vs Application-Guarded Tables

- **PostgreSQL RLS Enabled (7 tables):**
  - `inclusion_declarations` (`rls_inclusion_declarations_country_and_privilege` — country + `app.allow_sensitive_inclusion`)
  - `memberships` (`rls_memberships_country_isolation` + `rls_memberships_self_person_select` for pre-country `SELF_COUNTRY_DISCOVERY`)
  - `payments` (`rls_payments_country_isolation`)
  - `journals` (`rls_journals_country_isolation`)
  - `journal_lines` (`rls_journal_lines_country_isolation`)
  - `audit_events` (`rls_audit_events_country_select` + `rls_audit_events_country_insert`)
  - `support_cases` (`rls_support_cases_country_isolation`)
- **Application-Guarded & Composite-FK Scoped Tables:** Remaining domain tables (`persons`, `auth_identities`, `auth_sessions`, `oidc_auth_transactions`, `role_assignments`, `role_permissions`, `locations`, `location_closures`, `chapters`, `chapter_scopes`, `coordinator_assignments`, `sponsor_profiles`, etc.) enforce country and locality boundaries via `AuthSessionGuard`, `RbacGuard`, `CountryGuard`, `LocalityGuard`, `CountryContextService`, `LocationScopeService`, and PostgreSQL composite `(country_id, id)` foreign keys rather than table-level RLS so pre-context session authentication and country resolution remain deterministic without weakening isolation.

## Operational Verification Status

- **RLS Defined in SQL:** Yes (Phases 2 & 3 migrations).
- **RLS Enforced in API Runtime:** Yes—`PrismaService.runInContext()` and `PrismaService.runForCurrentRequest()` enforce transaction-local `set_config(..., true)` and reject `BYPASSRLS` roles.
- **Verified Against Real PostgreSQL 18:** Covered by `apps/api/test/phase3-security.integrity.e2e-spec.ts` (`pnpm test:db`), proving `NOBYPASSRLS` connection enforcement, fail-closed missing context, cross-country isolation, sensitive inclusion gating, global audit protection, and concurrent transaction pool isolation.
- **Note on Locality Isolation:** RLS isolates by `country_id`; locality/chapter isolation is enforced in the application layer via `LocationScopeService` + `LocalityGuard` using `location_closures`, `chapter_scopes`, and active `coordinator_assignments`.
