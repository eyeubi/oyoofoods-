# Oyoo Foods

A multi-vendor food delivery platform: a **Customer**, a **Rider** and a **Merchant** app (Expo / React Native) plus an
**Admin** dashboard (Next.js), all sharing one Supabase (PostgreSQL) backend.

> Status: **Phase 1 (Foundation) complete.** Authentication, roles, the full database schema with Row Level Security,
> the order state machine and the app shells are built and tested. Ordering, merchant, rider and admin workflows follow
> in Phases 2–5. See [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Quick start

```bash
npm i -g pnpm@9
pnpm install
pnpm check            # typecheck + lint + 84 tests, no credentials needed
```

Connecting the apps to a backend needs a Supabase project. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

```bash
pnpm dev:customer | dev:rider | dev:merchant | dev:admin
```

## Layout

```
apps/        customer · rider · merchant (Expo SDK 58)  ·  admin (Next.js 16)
packages/    theme · types · domain · validation · config · api-client · ui
supabase/    migrations · seed.sql · tests (PGlite) · config.toml
docs/        architecture, database, security, integrations, deployment, plan
```

## Documentation

- [Implementation plan & checklist](docs/IMPLEMENTATION_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database](docs/DATABASE.md)
- [Security](docs/SECURITY.md)
- [Integrations](docs/API_INTEGRATIONS.md)
- [Deployment](docs/DEPLOYMENT.md)

Brand color: `#FF322E`. All colors come from `@oyoo/theme`.
