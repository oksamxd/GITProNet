# Development Guide

## Prerequisites

- Node.js `>= 22.0.0`
- pnpm `>= 10.0.0`
- PostgreSQL `>= 15` (tested against PostgreSQL 18 locally)

## Environment Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Update `DATABASE_URL` with valid PostgreSQL credentials and target database name.
3. Optional: adjust `API_PORT`, `CORS_ORIGIN`, `WORKER_ID`, or `NEXT_PUBLIC_API_BASE_URL`.

## Common Commands

| Command                                           | Description                                              |
| ------------------------------------------------- | -------------------------------------------------------- |
| `pnpm install`                                    | Install all workspace dependencies                       |
| `pnpm prisma:generate`                            | Generate Prisma client for `apps/api`                    |
| `pnpm --filter @gitpronet/worker prisma:generate` | Generate Prisma client for `apps/worker`                 |
| `pnpm prisma:migrate:deploy`                      | Apply committed Prisma migrations to PostgreSQL          |
| `pnpm build`                                      | Build shared packages, API, worker, and Next.js frontend |
| `pnpm typecheck`                                  | Run strict TypeScript typechecking across all workspaces |
| `pnpm lint`                                       | Run ESLint across the repository                         |
| `pnpm format:check`                               | Verify Prettier formatting                               |
| `pnpm test`                                       | Run Jest unit and API integration tests                  |
| `pnpm test:e2e`                                   | Run Playwright browser shell tests                       |

## Coding Standards

- Maintain TypeScript `strict: true` and avoid `any`.
- Never bypass backend validation or authorization checks in the frontend.
- Never modify or overwrite existing Prisma migrations; always create additive migrations.
- Do not add fake authentication, hardcoded dashboard metrics, or simulated payments.
