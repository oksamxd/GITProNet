# GITProNet Membership & JANA Sponsorship Platform

Centralized modular monolith platform for GITProNet membership registration, verification, self-payment and sponsorship funding, locality-level coordination, financial reconciliation, and reporting under the JANA Framework.

## Monorepo Applications & Packages

- `apps/web` — Next.js App Router frontend (`React`, `TypeScript`, `Tailwind CSS`, `shadcn/ui`, `React Hook Form`, `Zod`)
- `apps/api` — NestJS REST API (`/api/v1`), Swagger (`/api/v1/docs`), OIDC/Cookie Authentication, RBAC & Country/Locality Guards, Prisma ORM, PostgreSQL (73 models across 14 domains)
- `apps/worker` — Background worker service for PostgreSQL heartbeats, `NOBYPASSRLS` execution context, and transactional outbox processing
- `packages/types` — Shared TypeScript interfaces and domain enums
- `packages/validation` — Shared Zod validation schemas
- `packages/config` — Environment configuration validation and platform constants
- `packages/shared` — Structured JSON logger, standardized error codes, and utility helpers

## Quick Start

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` for your PostgreSQL instance.
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Generate Prisma clients, apply additive migrations, and run the controlled baseline seed:
   ```bash
   pnpm prisma:generate
   pnpm --filter @gitpronet/worker prisma:generate
   pnpm prisma:migrate:deploy
   pnpm prisma:seed
   ```
4. Build shared packages and applications:
   ```bash
   pnpm build
   ```
5. Run verification suites:
   ```bash
   pnpm test       # Unit & NestJS HTTP specs
   pnpm test:db    # Real PostgreSQL schema, constraint, trigger, and RLS integration tests
   pnpm test:e2e   # Playwright browser shell specs
   ```
6. Start applications:
   ```bash
   pnpm dev:api
   pnpm dev:worker
   pnpm dev:web
   ```

## Health, Auth & API Documentation Endpoints

- `GET /api/v1/health` — API service liveness and metadata
- `GET /api/v1/health/database` — Real PostgreSQL connectivity probe (`SELECT 1`)
- `GET /api/v1/health/worker` — Background worker heartbeat status from PostgreSQL
- `GET /api/v1/auth/login` — Initiates OIDC Authorization Code + PKCE (`S256`) login
- `GET /api/v1/auth/callback` — Completes OIDC callback, resolves `Person`, issues HTTP-only session cookie
- `GET /api/v1/auth/me` — Returns current session, `Person`, authorized countries, roles, permissions, and locality scope
- `POST /api/v1/auth/switch-country` — Revalidates and switches active session country (CSRF-protected)
- `POST /api/v1/auth/logout` — Revokes server-side `AuthSession` and clears session cookie
- `GET /api/v1/countries`, `POST /api/v1/countries`, `GET/PATCH /api/v1/countries/:countryId`, lifecycle `/activate` & `/deactivate`, `/configuration`, `/policies`, `/locations/tree` — Country management & configuration versioning (Phase 4)
- `GET/POST /api/v1/locations`, `GET/PATCH /api/v1/locations/:locationId`, `/children`, `/descendants`, `/move` — Hierarchical location management (Phase 4)
- `GET/POST /api/v1/chapters`, `GET/PATCH /api/v1/chapters/:chapterId`, `GET/PUT /api/v1/chapters/:chapterId/scopes` — Chapter and locality scope management (Phase 4)
- `GET/POST /api/v1/coordinator-assignments`, `/candidates`, `GET/PATCH /api/v1/coordinator-assignments/:assignmentId`, `/revoke` — Coordinator assignment lifecycle & handover (Phase 4)
- `GET /api/v1/registrations/countries`, `/me`, `POST /drafts`, `PATCH /:applicationId`, `/contacts/request-otp`, `/contacts/verify-otp`, `POST /:applicationId/consents`, `/documents/presign-upload`, `/finalize`, `/download-url`, `/submit`, `/withdraw` — Resumable member registration & onboarding (Phase 5)
- `GET /api/v1/admin/registrations`, `GET /:applicationId`, `/start-review`, `/request-correction`, `/approve`, `/reject` — Country/locality-scoped administrative registration review & Membership conversion (Phase 5)
- `GET /api/v1/docs` — Swagger/OpenAPI interactive documentation (disabled in production unless `ENABLE_SWAGGER=true`)

## Documentation

- [Architecture](docs/architecture.md)
- [Authentication & Security Architecture](docs/auth-and-security-architecture.md)
- [Keycloak Local Development Setup](docs/keycloak-dev-setup.md)
- [Technology Stack](docs/technology-stack.md)
- [Project Structure](docs/project-structure.md)
- [Development Guide](docs/development-guide.md)
- [Database Architecture](docs/database-architecture.md)
- [Database Relationships](docs/database-relationships.md)
- [Database Security](docs/database-security.md)
- [Migration Guide](docs/migration-guide.md)
- [Render Deployment Guide](docs/deployment-render.md)
- [Requirement Traceability](docs/requirement-traceability.md)
