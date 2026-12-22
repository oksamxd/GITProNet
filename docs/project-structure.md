# Project Structure

```text
GITPRO/
├── .github/
│   └── workflows/
│       └── ci.yml                # GitHub Actions CI pipeline
├── apps/
│   ├── api/                      # NestJS REST API + Prisma schema & migrations
│   │   ├── prisma/
│   │   │   ├── migrations/
│   │   │   └── schema.prisma
│   │   ├── src/
│   │   │   ├── common/           # Logger, request-id middleware, exception filter
│   │   │   ├── config/           # API environment loader
│   │   │   ├── health/           # /api/v1/health{,/database,/worker}
│   │   │   ├── prisma/           # PrismaService & PrismaModule
│   │   │   ├── app.module.ts
│   │   │   ├── app.setup.ts
│   │   │   └── main.ts
│   │   └── test/                 # Supertest API integration specs
│   ├── web/                      # Next.js App Router frontend
│   │   ├── src/
│   │   │   ├── app/              # /, /login, /register, /member, /sponsor, /admin
│   │   │   ├── components/       # UI primitives, header, workspace shell, health panel
│   │   │   └── lib/              # Classname utilities
│   │   └── tests/                # Playwright E2E specs
│   └── worker/                   # Background worker process
│       └── src/
│           ├── config/           # Worker environment loader
│           ├── main.ts
│           └── worker.runner.ts  # Heartbeat & outbox poll loop
├── docs/                         # Architecture, stack, guide, traceability docs
├── packages/
│   ├── config/                   # Zod env schemas & shared platform constants
│   ├── shared/                   # Structured JSON logger, error codes, helpers
│   ├── types/                    # Shared TypeScript interfaces & domain enums
│   └── validation/               # Shared Zod validation schemas
├── .env.example
├── .gitignore
├── .prettierrc
├── eslint.config.mjs
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```
