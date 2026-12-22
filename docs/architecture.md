# Architecture Overview

## Modular Monolith Design

The platform is organized as a pnpm monorepo containing three deployable applications and four internal workspace packages:

1. **Frontend (`apps/web`)**: Renders the public portal and role-specific workspaces. It communicates strictly with the NestJS REST API over `/api/v1` and never connects directly to PostgreSQL.
2. **Backend API (`apps/api`)**: Owns domain rules, OIDC/cookie authentication (Phase 3+), RBAC and country/locality isolation, Razorpay payment verification (Phase 8+), sponsorship allocation, audit logging, and PostgreSQL persistence via Prisma.
3. **Background Worker (`apps/worker`)**: Shares Prisma schema and domain utilities to record periodic worker heartbeats (`worker_heartbeats`) and process `outbox_events` and `background_jobs` asynchronously.

## Cross-Cutting Infrastructure (Phase 1)

- **API Versioning**: URI versioning (`/api/v1`) configured globally in `apps/api/src/app.setup.ts`.
- **Request Correlation & Structured Logging**: Every HTTP request receives an `x-request-id` header and emits structured JSON logs via `@gitpronet/shared`.
- **Global Exception Handling**: `AllExceptionsFilter` converts NestJS `HttpException` and unhandled exceptions into a uniform `ApiErrorResponse` envelope without leaking internal stack traces.
- **Request Validation**: Global NestJS `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) paired with shared Zod schemas in `@gitpronet/validation`.
- **Health Monitoring**:
  - `/api/v1/health`: Process uptime and version metadata.
  - `/api/v1/health/database`: Executes `SELECT 1` against PostgreSQL via Prisma.
  - `/api/v1/health/worker`: Inspects the latest `worker_heartbeats` record and enforces `WORKER_HEARTBEAT_STALE_MS`.

## Data Layer Foundation (Phase 2)

- **PostgreSQL + Prisma Schema**: 71 baseline models organized across 13 core modules (`Global Identity`, `Country Management`, `Geographic Locations`, `Roles & Permissions`, `Membership Management`, `Fees & Policy`, `Inclusion Information`, `Sponsor Management`, `Financial Management`, `Sponsorship Allocation`, `Advisory & Local Organization`, `Communication & Support`, `Audit & Background Processing`) plus `WorkerHeartbeat` and Phase 3 session/transaction models (`AuthSession`, `OidcAuthTransaction`).
- **Structural Invariants**: UUID primary keys, `TIMESTAMPTZ` timestamps, integer minor-unit (`BIGINT`) financial amounts, composite `(country_id, id)` foreign keys preventing cross-country joins, immutable audit/ledger triggers, deferrable double-entry journal balancing, allocation capacity guards, and PostgreSQL Row-Level Security (RLS) foundations.
- See [Database Architecture](database-architecture.md), [Database Relationships](database-relationships.md), and [Database Security](database-security.md) for detailed specifications.

## Authentication, Authorization & Runtime RLS (Phase 3)

- **Generic OIDC + PKCE (`S256`)**: `AuthModule` (`openid-client` v6 with `enableNonRepudiationChecks` for mandatory JWKS JWS verification) executes server-side authorization code exchange, encrypted short-lived `OidcAuthTransaction` storage, and opaque SHA-256-hashed server-side `AuthSession` cookies (`HttpOnly`, `SameSite`, CSRF token companion cookie).
- **Global Identity Resolution**: `IdentityModule` maps trusted `(issuer, subject)` pairs to `Person` via `AuthIdentity`, rejects revoked identities, preserves `ContactOwnershipHistory`, and restricts email linking strictly to verified claims matching verified non-conflicting contacts.
- **DB-Derived RBAC, Country & Locality Guards**: `AuthorizationModule` resolves active time-bounded `RoleAssignment`s across the 8 `SystemRoleCode` roles, evaluates `RolePermission` mappings (default-deny), validates country authorization via `CountryContextService`, and enforces descendant/chapter locality scopes via `LocationClosure` and `CoordinatorAssignment`.
- **Transaction-Local PostgreSQL RLS & Audit Logging**: `PrismaService.runInContext()` and `WorkerRunner.runWithExecutionContext()` establish transaction-local `set_config(..., true)` variables (`app.current_country_id`, `app.current_role`, `app.allow_sensitive_inclusion`, `app.audit_write_system`) under the `NOBYPASSRLS` `gitpronet_app` role, while `AuditService` records redacted append-only security events. See [Auth & Security Architecture](auth-and-security-architecture.md).

## Country, Location, Chapter & Coordinator Management (Phase 4)

- **Country Administration (`CountriesModule`)**: `GLOBAL_ADMIN` country creation (with initial v1 configuration and optional primary `CountryDomain`), safe lifecycle activation and dependency-checked deactivation, versioned `CountryConfiguration` snapshots with `CountryDomain` binding, and `PolicyVersion` + `CountryPolicyVersion` management.
- **Location Hierarchy (`LocationsModule`)**: Country-scoped geographic tree (`COUNTRY → STATE → DISTRICT → TALUK → VILLAGE_TOWN → WARD`) backed by PostgreSQL `LocationClosure` triggers, sorted row-level country locking (`SELECT ... FOR UPDATE`) for concurrent cycle-safe subtree moves, and `LOCAL_COORDINATOR` jurisdiction enforcement via `LocationScopeService`.
- **Chapter & Coordinator Administration (`ChaptersModule`, `CoordinatorAssignmentsModule`)**: Country-consistent chapter management, duplicate-free `ChapterScope` assignments, candidate lookup, scope-validated `CoordinatorAssignment` creation (blocking self-assignment), and audit-logged revocation/handover workflows, exposed in the Next.js Admin Workspace (`/admin/countries`, `/admin/locations`, `/admin/chapters`, `/admin/coordinators`).

## Resumable Registration & Member Onboarding (Phase 5)

- **Registration State Machine & Snapshot Pinning (`RegistrationsModule`)**: Supports resumable `DRAFT`/`IN_PROGRESS`/`PENDING_SUBMISSION`/`SUBMITTED`/`UNDER_REVIEW`/`NEEDS_CORRECTION`/`APPROVED`/`REJECTED`/`WITHDRAWN`/`EXPIRED` transitions with optimistic concurrency (`version`), submission `idempotencyKey` deduplication, and immutable `RegistrationRequirementSnapshot` pinning (`CountryConfiguration` + active `PolicyVersion` + `MembershipTerms`) captured at draft creation.
- **Verified Contact OTP & Ownership Protection (`ContactVerificationService`)**: Issues HMAC-SHA256 hashed 6-digit OTP challenges through `ContactOtpDeliveryAdapter` (Resend email / webhook SMS / fail-closed `unconfigured` development queue), tracks attempts/expiry, and verifies `Contact` + `ContactOwnershipHistory` while blocking cross-person contact hijacking.
- **Private Document Storage & Malware Scanning (`StorageModule`, `WorkerRunner`)**: Issues HMAC-signed local or AWS SigV4 S3-compatible presigned `PUT`/`GET` URLs, validates magic-byte signatures and SHA-256 digests on finalize, enforces fail-closed malware scanning (`MALWARE_SCANNER_PROVIDER=none` keeps `PENDING_SCAN` and never fabricates `CLEAN`; `clamav` streams `INSTREAM`), and asynchronously scans queued outbox events inside the worker's `NOBYPASSRLS` transaction context.
- **Administrative Review & Atomic Membership Conversion (`/register`, `/admin/registrations`)**: Enforces country/locality-scoped reviewer access (`registration:review:read`, `registration:review:decide`), guarantees submitted applications never auto-grant membership, and converts approved applications atomically into `Membership`, immutable `MembershipIdentifier`, `MembershipProfile`, `MembershipEntitlement`, `MembershipReview`, `MembershipHistory`, `OutboxEvent`, `AuditEvent`, and `RoleAssignment` (`MEMBER` or `STUDENT`).
