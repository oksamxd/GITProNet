# Authentication, Identity Resolution, RBAC & Runtime RLS Architecture

This document covers the Phase 3 security architecture implemented across `@gitpronet/types`, `@gitpronet/config`, `@gitpronet/validation`, `@gitpronet/shared`, `apps/api`, `apps/worker`, and `apps/web`.

---

## 1. Generic OpenID Connect (OIDC) Authentication

- **Library:** `openid-client` v6 (`apps/api/src/auth/oidc-client.service.ts`) configured via `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`, and `OIDC_AUDIENCE`.
- **Provider Independence:** Keycloak is used solely for local development (`docker-compose.yml` + `infra/keycloak/gitpronet-dev-realm.json`). No Keycloak-specific SDK or claim schema is hardcoded into business logic.
- **Security Controls:**
  - Mandatory PKCE (`S256`) with `code_verifier` and `nonce` encrypted with AES-256-GCM (`CryptoTokenService.encryptSecret`) inside `oidc_auth_transactions`.
  - Browser transaction binding via short-lived HTTP-only `gitpronet_oidc_tx` cookie.
  - Atomic single-use transaction consumption (`updateMany` where `consumedAt IS NULL AND expiresAt > NOW()`).
  - Mandatory JWS signature validation via `enableNonRepudiationChecks`, plus explicit `iss`, `aud`, `exp`, `iat`, `nonce`, and `state` checks.

```mermaid
sequenceDiagram
    participant B as "Browser (Next.js)"
    participant API as "NestJS API (/api/v1/auth)"
    participant DB as "PostgreSQL (oidc_auth_transactions / auth_sessions)"
    participant IdP as "OIDC Provider (Keycloak / Prod IdP)"

    B->>API: "GET /api/v1/auth/login?returnTo=/member"
    API->>IdP: "GET /.well-known/openid-configuration"
    API->>API: "Generate state, nonce, PKCE S256 verifier, binding token"
    API->>DB: "INSERT OidcAuthTransaction (hashes + AES-GCM encrypted verifier)"
    API-->>B: "302 Redirect to IdP + Set-Cookie gitpronet_oidc_tx (HttpOnly)"
    B->>IdP: "User authenticates"
    IdP-->>B: "302 Redirect to /api/v1/auth/callback?code=...&state=..."
    B->>API: "GET /api/v1/auth/callback + gitpronet_oidc_tx cookie"
    API->>DB: "Atomic UPDATE consumed_at WHERE unconsumed AND unexpired"
    API->>IdP: "POST /token (code + code_verifier)"
    API->>IdP: "GET /jwks (verify JWS signature, iss, aud, exp, iat, nonce)"
    API->>API: "IdentityResolutionService.resolveFromOidcClaims()"
    API->>DB: "INSERT AuthSession (HMAC-SHA256 token_hash + csrf_token_hash)"
    API-->>B: "302 Redirect to Frontend + Set-Cookie gitpronet_session (HttpOnly) & gitpronet_csrf"
```

---

## 2. Global Person Identity Resolution

- Implemented in `apps/api/src/identity/identity-resolution.service.ts`.
- Enforces `(issuer, subject)` uniqueness on `auth_identities`, rejects revoked identities (`revokedAt IS NOT NULL`), and handles concurrent first-time logins (`P2002` recovery).
- **Verified Contact Linking Rule:** Unverified provider emails/phones **never** auto-link to an existing `Person`. Linking to an existing `Person` occurs only when the provider explicitly marks the claim verified, `person.status === 'ACTIVE'`, an active verified `Contact` exists, the `Person` has **no previously revoked** `AuthIdentity` for that same `issuer` (preventing revoked-account recovery via new subjects), and no conflicting active `AuthIdentity` exists for that `issuer`. Authentication never auto-creates a `Membership`.

```mermaid
flowchart TD
    A["Verified OIDC Claims (issuer, sub, email_verified, phone_verified)"] --> B{"Lookup AuthIdentity by (issuer, sub)"}
    B -->|Found| C{"authIdentity.revokedAt != null?"}
    C -->|Yes| D["Reject 401 IDENTITY_REVOKED + AuditEvent"]
    C -->|No| E["Update lastVerifiedAt & return existing Person"]
    B -->|Not Found| F{"Claim explicitly verified by IdP?"}
    F -->|No| G["Atomic tx: Create new Person + AuthIdentity (no auto Membership)"]
    F -->|Yes| H{"Verified active Contact exists?"}
    H -->|No| G
    H -->|Yes| I{"Single Person & no active AuthIdentity for same issuer?"}
    I -->|No| J["Reject 409 CONFLICT (explicit linking required)"]
    I -->|Yes| K["Atomic tx: Link AuthIdentity + ContactOwnershipHistory + AuditEvent"]
```

---

## 3. Session Lifecycle & Security Hardening

- **Opaque Session Tokens:** 32-byte cryptographically random `base64url` tokens (`CryptoTokenService.generateOpaqueToken`). Only HMAC-SHA256 hashes (`token_hash`, `csrf_token_hash`) are stored in `auth_sessions`.
- **Atomic Session Audit Guarantees:** Session creation (`createSession` / `AUTH_LOGIN_SUCCESS`), rotation (`rotateSession`), revocation/logout (`revokeSession` / `AUTH_LOGOUT`), and country switching (`switchCountry`) execute the `auth_sessions` mutation and critical `AuditEvent` insertion inside a single ACID database transaction (`runInContext` with `allowSystemAuditWrite: true`), ensuring critical audit failures roll back the state change. Non-critical transactional audit events preserve `SAVEPOINT gitpronet_audit_sp` isolation.
- **Cookies & CSRF Deployment Topologies:**
  - `gitpronet_session` is `HttpOnly`, `SameSite=Lax` (configurable), `Secure` in production, explicit `Path` and `MaxAge`; `gitpronet_csrf` is readable by client JavaScript (`httpOnly: false`) and bound to `AuthSession.csrfTokenHash` in PostgreSQL via `CsrfGuard` (`Origin` allowlist + HMAC `timingSafeEqual` match on `x-csrf-token`).
  - **Supported Topologies (`apiEnvSchema` enforced):**
    1. **Same-origin (`https://india.gitpronet.org` proxy for web + `/api/v1`):** Leave `COOKIE_DOMAIN` unset (`host-only`), `COOKIE_SAME_SITE=lax`, `COOKIE_SECURE=true`.
    2. **Subdomains under `gitpronet.org` (e.g., `india.gitpronet.org` + `api.gitpronet.org`):** Set `COOKIE_DOMAIN=.gitpronet.org`, `COOKIE_SAME_SITE=lax`, `COOKIE_SECURE=true`, `CORS_ORIGIN=https://india.gitpronet.org`, `FRONTEND_URL=https://india.gitpronet.org`.
    3. **Separate unrelated origins:** Browser Same-Origin Policy prevents frontend JS from reading `document.cookie` across unrelated eTLD+1 hosts; CSRF validation is intentionally never weakened to accommodate split unrelated domains (use a reverse proxy or shared parent domain instead).
- **Open-Redirect Hardening:** `sanitizeInternalReturnPath()` (`@gitpronet/validation`) validates `returnTo` across login validation, `AuthController.callback`, and frontend `auth-client.ts`, rejecting external hosts, `//`, `/\`, backslashes, control characters, and malformed URL encodings.
- **Session Endpoints:**
  - `GET /api/v1/auth/login` (Rate-limited)
  - `GET /api/v1/auth/callback` (Rate-limited)
  - `GET /api/v1/auth/me`
  - `POST /api/v1/auth/switch-country` (CSRF-protected)
  - `POST /api/v1/auth/rotate-session` (CSRF-protected)
  - `POST /api/v1/auth/logout` (CSRF-protected, revokes session, clears cookies, returns optional OIDC `endSessionUrl`)

---

## 4. Global Default-Deny Guard Pipeline & RBAC Developer Guide

- All HTTP guards are registered globally via `APP_GUARD` in `apps/api/src/app.module.ts` in strict order (`ThrottlerGuard` -> `AuthSessionGuard` -> `CsrfGuard` -> `RbacGuard` -> `CountryGuard` -> `LocalityGuard`), followed by `SecurityContextInterceptor` (`APP_INTERCEPTOR`). Routes must **not** duplicate `@UseGuards(...)` unless custom guards are added.
- **How developers must declare endpoints:**
  - **Public endpoints** (health checks, `/auth/login`, `/auth/callback`): must be explicitly decorated with `@Public()`. Global guards short-circuit cleanly without assuming authenticated state.
  - **Self-service session endpoints** (`/auth/me`, `/auth/switch-country`, `/auth/rotate-session`, `/auth/logout`): must be decorated with `@AuthenticatedSelfService()`.
  - **All protected business endpoints**: must declare explicit authorization metadata (`@Roles(...)`, `@RequirePermissions(...)`, and/or `@RequireSensitiveInclusion()`, plus `@RequireCountry()` / `@RequireLocality()` where scoped). Any non-`@Public()` route omitting all authorization metadata is **denied by default (`403 Forbidden`)** by `RbacGuard`.
- Aligned `UserRole` (`packages/types/src/domain.ts`) strictly to the 8 Prisma `SystemRoleCode` values (`MEMBER`, `STUDENT`, `SPONSOR`, `LOCAL_COORDINATOR`, `COUNTRY_ADMIN`, `FINANCE_OFFICER`, `FINANCE_APPROVER`, `GLOBAL_ADMIN`).
- `AuthorizationService` evaluates `role_assignments` (`status = 'ACTIVE'`, `startDate <= NOW()`, `endDate IS NULL OR > NOW()`, matching `countryId` or global `GLOBAL_ADMIN`) and resolves `role_permissions` + `permission_definitions` from PostgreSQL.
- `inclusion:read_restricted` is **never** assigned by default to ordinary roles; `@RequireSensitiveInclusion()` + `RbacGuard` require explicit `inclusion:read_restricted` permission before enabling `app.allow_sensitive_inclusion = 'true'`.
- `AuthorizationService.assertRoleGrantAuthorized()` blocks self-role elevation, `COUNTRY_ADMIN` granting `GLOBAL_ADMIN`, and cross-country role grants.

```mermaid
flowchart TD
    R["Incoming HTTP Request"] --> G1["AuthSessionGuard: Validate HttpOnly Cookie & AuthSession"]
    G1 -->|Missing / Expired / Revoked| E401["401 Unauthorized + AuditEvent"]
    G1 -->|Valid| CTX["Build RequestSecurityContext from DB (ignore client x-role / x-country-id)"]
    CTX --> G2["RbacGuard: Check @Roles, @RequirePermissions, @RequireSensitiveInclusion"]
    G2 -->|Missing Role / Permission| E403A["403 Forbidden + AuditEvent"]
    G2 -->|Authorized| G3["CountryGuard: Verify activeCountryId & route countryId match"]
    G3 -->|Mismatch / Missing| E403B["403 COUNTRY_ACCESS_DENIED + AuditEvent"]
    G3 -->|Authorized| G4["LocalityGuard: Verify locationId via LocationScopeService"]
    G4 -->|Outside Scope| E403C["403 LOCALITY_ACCESS_DENIED + AuditEvent"]
    G4 -->|Authorized| H["Handler executes PrismaService.runForCurrentRequest()"]
```

---

## 5. Country Authorization & Switching

- `CountryContextService` resolves authorized countries from active `RoleAssignment`, active/unrevoked `Membership` (excluding `CLOSED` and `SUSPENDED`), active `SponsorProfile`, and active `GLOBAL_ADMIN` grants.
- **Pre-Country Membership Discovery (`SEC-01`):** Because `memberships` is protected by PostgreSQL RLS before an active country exists, `CountryContextService.getAuthorizedCountries()` executes inside `PrismaService.runForPersonCountryDiscovery(personId, ...)`, establishing transaction-local `app.current_role = 'SELF_COUNTRY_DISCOVERY'` and `app.current_person_id = personId` backed by read-only policy `rls_memberships_self_person_select` (`FOR SELECT`). This never trusts client headers, never permits mutations, and never leaks another `Person`'s memberships.
- Client headers like `x-country-id` are **never** trusted as proof of authorization.

```mermaid
sequenceDiagram
    participant C as "Authenticated Client"
    participant AC as "AuthController (/auth/switch-country)"
    participant CS as "CountryContextService"
    participant DB as "PostgreSQL"

    C->>AC: "POST /api/v1/auth/switch-country { countryId } + Cookie + x-csrf-token"
    AC->>AC: "AuthSessionGuard + CsrfGuard"
    AC->>CS: "switchCountry(securityContext, input)"
    CS->>DB: "Verify target Country is ACTIVE"
    CS->>DB: "getAuthorizedCountries(personId)"
    alt "Not authorized for target country"
        CS->>DB: "Record AuditEvent AUTH_COUNTRY_SWITCH_DENIED"
        CS-->>C: "403 COUNTRY_ACCESS_DENIED"
    else "Authorized"
        CS->>DB: "Re-evaluate RoleAssignments, RolePermissions & LocationScope"
        CS->>DB: "UPDATE auth_sessions SET active_country_id = targetCountry.id"
        CS->>DB: "Record critical AuditEvent AUTH_COUNTRY_SWITCHED"
        CS-->>C: "200 SwitchCountryResponse"
    end
```

---

## 6. Locality Authorization

- `LocationScopeService` resolves active `CoordinatorAssignment`s (`status = 'ACTIVE'`, valid date range, active country) and active `RoleAssignment`s with `locationId` or `chapterId` (joining `ChapterScope` for `ACTIVE` chapters).
- Descendant localities are expanded via `location_closures` (`ancestor_id IN roots`) within the same `country_id`.

```mermaid
flowchart LR
    P["Authenticated Person + activeCountryId"] --> CA["Active CoordinatorAssignments & RoleAssignments"]
    CA --> L1["Direct locationId Roots"]
    CA --> CH["Active Chapter -> ChapterScope locationId Roots"]
    L1 --> LC["Query location_closures (ancestor_id IN roots AND country_id = activeCountryId)"]
    CH --> LC
    LC --> SET["Effective localityScopeIds Set"]
    SET --> CHK{"Requested locationId in activeCountry AND in localityScopeIds?"}
    CHK -->|Yes| OK["Allow Request"]
    CHK -->|No| DENY["403 LOCALITY_ACCESS_DENIED + AuditEvent"]
```

---

## 7. Runtime PostgreSQL RLS Transaction Lifecycle

- `PrismaService.runInContext()` executes inside `prisma.$transaction(async (tx) => ...)` and sets transaction-local variables via parameterized `set_config(..., true)`.
- In production, `PrismaService.onModuleInit()` rejects `rolsuper` or `rolbypassrls` connections. In non-production dev/test, `runInContext()` executes `SET LOCAL ROLE "gitpronet_app"` when connected as a privileged migration user and verifies `rolsuper = false && rolbypassrls = false` before running queries.
- `WorkerRunner.runWithExecutionContext()` enforces the same fail-closed transaction context contract for future background outbox jobs accessing RLS-protected tables.

```mermaid
sequenceDiagram
    participant Svc as "API Service / Worker"
    participant PS as "PrismaService.runInContext()"
    participant PG as "PostgreSQL 18 (gitpronet_app NOBYPASSRLS)"

    Svc->>PS: "runInContext({ countryId, role, allowSensitiveInclusion })"
    PS->>PS: "Fail closed if role missing or required countryId absent"
    PS->>PG: "BEGIN TRANSACTION"
    PS->>PG: "Verify current_user has rolsuper=false AND rolbypassrls=false"
    PS->>PG: "SELECT set_config('app.current_country_id', $1, true), set_config('app.current_role', $2, true), set_config('app.allow_sensitive_inclusion', $3, true), set_config('app.audit_write_system', $4, true)"
    PG-->>PG: "RLS policies evaluate transaction-local GUCs"
    Svc->>PG: "Execute Prisma queries on tx"
    PS->>PG: "COMMIT (transaction-local GUCs automatically cleared before pool reuse)"
```
