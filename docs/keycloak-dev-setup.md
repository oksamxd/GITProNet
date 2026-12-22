# Keycloak Local Development Setup

This guide describes how to run the local Keycloak OpenID Connect provider alongside PostgreSQL 18 for Phase 3+ development.

> **Important:** All credentials in `docker-compose.yml` and `infra/keycloak/gitpronet-dev-realm.json` are strictly for **local development only**. Production environments must supply an external HTTPS OIDC provider via environment variables (`OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`).

## 1. Start PostgreSQL and Keycloak

```bash
docker compose up -d
```

- **PostgreSQL 18:** `127.0.0.1:5432` (database `gitpronet_dev`)
- **Keycloak 26:** `http://localhost:8080`
  - Admin Console: `http://localhost:8080` (`admin` / `dev_keycloak_admin_password`)
  - Imported Realm: `gitpronet-dev`
  - OIDC Discovery URL: `http://localhost:8080/realms/gitpronet-dev/.well-known/openid-configuration`

## 2. Configure Environment Variables

Copy `.env.example` to `.env` and ensure the following OIDC and database variables are configured:

```env
DATABASE_MIGRATION_URL=postgresql://postgres:dev_postgres_migration_password@127.0.0.1:5432/gitpronet_dev?schema=public
DATABASE_URL=postgresql://gitpronet_app:CHANGE_TO_LOCAL_APP_PASSWORD@127.0.0.1:5432/gitpronet_dev?schema=public

OIDC_ISSUER_URL=http://localhost:8080/realms/gitpronet-dev
OIDC_CLIENT_ID=gitpronet-api-dev
OIDC_CLIENT_SECRET=dev-only-keycloak-client-secret-change-in-prod
OIDC_REDIRECT_URI=http://localhost:4000/api/v1/auth/callback
OIDC_ALLOW_INSECURE_HTTP=true
SESSION_SECRET=replace-with-at-least-32-character-random-secret
```

## 3. Apply Migrations, Provision Runtime Role Password, and Seed

1. Run migrations using elevated migration credentials:
   ```bash
   DATABASE_URL=$DATABASE_MIGRATION_URL pnpm prisma:migrate:deploy
   ```
2. Set a local password for the `gitpronet_app` `LOGIN NOSUPERUSER NOBYPASSRLS` role in PostgreSQL matching `DATABASE_URL`:
   ```sql
   ALTER ROLE "gitpronet_app" WITH PASSWORD 'CHANGE_TO_LOCAL_APP_PASSWORD';
   ```
3. Run the controlled reference seed:
   ```bash
   DATABASE_URL=$DATABASE_MIGRATION_URL pnpm prisma:seed
   ```

## 4. Development Keycloak Accounts

Defined in `infra/keycloak/gitpronet-dev-realm.json` (PKCE `S256` enabled):

- `dev-member@gitpronet.local` / `DevMemberPass!2026`
- `dev-admin@gitpronet.local` / `DevAdminPass!2026`

## 5. Automated Testing Note

Automated API integration tests (`apps/api/test/phase3-auth-oidc.e2e-spec.ts`) do **not** require a running Keycloak container—they run `openid-client` v6 against an isolated in-process HTTP OIDC/JWKS server (`MockOidcTestServer`) to test PKCE, signature verification, JWKS key rotation, and negative claim checks deterministically in CI.
