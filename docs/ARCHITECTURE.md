# Oyoo Foods — Architecture

## Overview

```
                ┌────────────────┐ ┌───────────────┐ ┌──────────────────┐ ┌─────────────────────┐
                │ Customer app   │ │ Rider app     │ │ Merchant app     │ │ Admin dashboard     │
                │ Expo / RN      │ │ Expo / RN     │ │ Expo / RN        │ │ Next.js 16 (web)    │
                └───────┬────────┘ └──────┬────────┘ └────────┬─────────┘ └──────────┬──────────┘
                        │ anon key + user JWT (supabase-js)    │                      │ @supabase/ssr cookies
                        └──────────────┬───────────────────────┴──────────────────────┘
                                       ▼
          ┌─────────────────────────────────────────────────────────────────────────────┐
          │ Supabase                                                                    │
          │  Auth ─ PostgREST (tables + RPC) ─ Realtime ─ Storage ─ Edge Functions      │
          │                     │                                                       │
          │                     ▼                                                       │
          │  PostgreSQL 17: RLS on every table, SECURITY DEFINER RPCs for all writes    │
          │  that touch money, order state, approvals or roles; append-only audit/ledger│
          └─────────────────────────────────────────────────────────────────────────────┘
                                       ▲
                    Edge Functions (Phase 6): payment webhooks, push fan-out, geocoding proxy
```

This is a **modular monolith**: one database is the single source of truth for users, orders, payments and payouts.
There are no queues, caches or extra services. Add them only when measurement shows a need.

## Repository layout

| Path                                           | Purpose                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `apps/customer`, `apps/rider`, `apps/merchant` | Expo SDK 58 apps (Expo Router, `src/app` routes). Separate bundle IDs, same design system.                  |
| `apps/admin`                                   | Next.js 16 App Router. Server components and server actions query Supabase as the signed-in admin.          |
| `packages/theme`                               | Design tokens: colors (#FF322E primary), typography, spacing, radii, contrast helpers.                      |
| `packages/types`                               | Enums mirrored from PostgreSQL plus row/model types.                                                        |
| `packages/domain`                              | Pure business logic: order state machine, pricing, money formatting, distance. Mirrors SQL.                 |
| `packages/validation`                          | Zod schemas for forms and RPC inputs, plus upload limits.                                                   |
| `packages/config`                              | Zod-validated public/server env, and a guard against secrets in public prefixes.                            |
| `packages/api-client`                          | Supabase client factory and typed auth/profile calls returning `Result<T>`.                                 |
| `packages/ui`                                  | React Native component kit, mobile `AuthProvider`, auth screens, `AccessGate`, SecureStore session storage. |
| `supabase/migrations`                          | Ordered SQL migrations (schema, RLS, RPCs, storage).                                                        |
| `supabase/tests`                               | PGlite-based migration, RLS and lifecycle tests.                                                            |
| `supabase/seed.sql`                            | Development data only.                                                                                      |
| `scripts/`                                     | Asset generation and operational scripts.                                                                   |

## Key principles

1. **The database authorizes.** UI guards such as `AccessGate`, `Stack.Protected` and the Next.js proxy only improve UX.
   Every table has RLS. Client roles have no write privileges on order, financial or role tables. Those writes go through
   `SECURITY DEFINER` functions that check the caller (`private.is_admin()`, `private.is_store_member()`, …).
2. **The server computes money.** Clients send product IDs and quantities, never prices. All amounts are integer minor units.
   Order rows snapshot prices, fees, tax rate and commission rate.
3. **The state machine is explicit.** `order_status_transitions` lists every allowed (from, to, actor) triple.
   `private.apply_order_transition` locks the row, checks the triple and writes history. A trigger rejects any other status change.
   `@oyoo/domain` holds a copy for UI decisions, and a test fails if the two drift.
4. **Separate state axes.** `orders.status` is the customer-facing lifecycle. `payment_status`, the `delivery_assignments.status`
   values and `payout_status` are independent.
5. **Shared code, separate apps.** The three mobile apps are thin route layers over `@oyoo/ui` and `@oyoo/api-client`.

## Order lifecycle

```
pending_payment ──system──▶ placed ──merchant──▶ accepted ──merchant──▶ preparing ──merchant──▶ ready_for_pickup
      │  └─system─▶ payment_failed   │                    │                       │                     │ rider
      └─customer/admin/system─▶ cancelled ◀─customer/admin/system  ◀─merchant/admin ◀─merchant/admin      ▼
                                     │                                                       picked_up ──rider──▶ on_the_way ──rider──▶ delivered
                                     └─merchant/admin─▶ rejected                                 └──rider/admin──▶ delivery_failed ◀──┘
```

Admin can perform every merchant and rider transition. Overrides require a reason and are audited.
Cash orders start at `placed`. Online-payment orders start at `pending_payment` and move on only after a verified webhook.

## Mobile app structure (each app)

```
src/app/_layout.tsx          env check → AuthProvider → Stack with Stack.Protected (signedIn / signedOut)
src/app/(auth)/…             sign-in, sign-up (requests the app's role), forgot-password
src/app/(app)/_layout.tsx    AccessGate(role) → app stack
src/app/(app)/index.tsx      home
src/lib/env.ts               reads EXPO_PUBLIC_* (statically, so Expo can inline them)
```

The splash screen stays up until the stored session is restored. Tokens refresh only while the app is in the foreground.
An unexpected `SIGNED_OUT` event shows a "session expired" notice.

## Realtime and polling (planned, Phase 2–4)

- Customer order screen: subscribe to its own `orders` row and `order_status_history` (RLS applies to Realtime).
- Merchant: subscribe to `orders` filtered by `store_id`.
- Rider location: riders write at most every `location_update_interval_seconds`. Customers read the latest row and see a
  "stale" label after `location_stale_after_seconds`.
- Push notifications only nudge the user. Screens always re-read state from the database.
