# Technology Stack

| Layer                              | Technology                            | Purpose                                                  |
| ---------------------------------- | ------------------------------------- | -------------------------------------------------------- |
| Monorepo & Package Manager         | pnpm Workspaces                       | Workspace linking and build orchestration                |
| Language                           | TypeScript (Strict Mode)              | End-to-end type safety across apps and packages          |
| Frontend Framework                 | Next.js (App Router) + React          | Server/client rendering and workspace routing            |
| Styling & UI                       | Tailwind CSS + shadcn/ui patterns     | Accessible, composable component primitives              |
| Forms & Client Validation          | React Hook Form + Zod                 | Schema-driven form validation (`@gitpronet/validation`)  |
| Backend Framework                  | NestJS                                | Modular REST API (`/api/v1`), DI, guards, filters        |
| API Documentation                  | Swagger / OpenAPI (`@nestjs/swagger`) | Contract documentation at `/api/v1/docs`                 |
| Database & ORM                     | PostgreSQL + Prisma ORM               | Relational persistence, migrations, transactional outbox |
| Background Processing              | Node.js Worker (`apps/worker`)        | Heartbeat tracking and outbox consumer                   |
| Authentication (Phase 3)           | OIDC + HTTP-only cookies              | Identity federation and RBAC/locality isolation          |
| Payments (Phase 8)                 | Razorpay                              | Server-verified orders, signed webhooks, reconciliation  |
| Storage & Messaging (Later Phases) | AWS S3, Resend, SMS Adapter           | Adapter-based external service integrations              |
| Testing                            | Jest + Supertest + Playwright         | Unit, API integration, and browser E2E verification      |
| CI/CD & Quality                    | GitHub Actions, ESLint, Prettier      | Automated lint, typecheck, build, and test gates         |
