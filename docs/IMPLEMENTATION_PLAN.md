# Oyoo Foods — Implementation Plan & Checklist

Status legend: ✅ done and verified by tests/builds · 🟡 partial · ⬜ not started · ⛔ blocked (credential or business decision)

Last updated: 2026-10-30 (end of Phase 3)

## Repository inspection (2026-10-29)

- The repository was empty: no existing code, dependencies or git history to preserve.
- Tooling found: Node 24.16, npm 11.13, git 2.54. **Not installed:** pnpm (installed globally as 9.15.9), Docker, Supabase CLI.
- Because Docker is unavailable, `supabase start` cannot run on this machine. Migrations and RLS are instead verified against
  real PostgreSQL 17 compiled to WASM (PGlite) with a shim for Supabase's `auth`/`storage` schemas (see `supabase/tests/`).
  Migrations must still be applied to a real Supabase project before Phase 2 acceptance (see "Blocked" below).

## Decisions taken (change via a documented decision, not ad hoc)

| Topic                    | Decision                                                                                                                          | Where                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Monorepo                 | pnpm workspaces + Turborepo; shared packages consumed as TypeScript source                                                        | `pnpm-workspace.yaml`, `turbo.json`     |
| Money                    | Integer minor units (`bigint` in SQL, safe integers in TS); half-up rounding via `apply_bps`                                      | `@oyoo/domain`, `*_foundation.sql`      |
| Currency                 | Pakistan launch: PKR, stored in paisa (minor units), shown as whole rupees ("Rs 1,199"); migration 022 converted earlier USD data | `platform_settings`                     |
| Tax                      | `tax_bps` applied to (subtotal − discount); fees untaxed                                                                          | `calculateOrderTotals`                  |
| Commission               | `default_commission_bps` (15%) with per-store admin-only override; charged on (subtotal − discount)                               | `store_commission_overrides`            |
| Order state              | Explicit transition table enforced in SQL; payment and delivery states are separate enums                                         | `order_status_transitions`              |
| Customer cancellation    | Only in `placed` (or `pending_payment`), within `customer_cancel_window_seconds` (120 s)                                          | `customer_cancel_order`                 |
| Dispatch policy          | One live assignment per order; one active delivery per rider                                                                      | unique partial indexes                  |
| Opening hours            | Store-local timezone; a store with no hours rows is open whenever `is_open` is on                                                 | `is_store_open`                         |
| Rider location           | Latest position only, no history retained                                                                                         | `rider_locations`                       |
| Service areas            | Circles (center + radius) carrying the delivery-fee rule; PostGIS not required                                                    | `service_areas`                         |
| Session storage (mobile) | Supabase session chunked into Expo SecureStore (Keychain/Keystore)                                                                | `packages/ui/src/auth/secureStorage.ts` |
| Admin auth               | `@supabase/ssr` cookies; `requireAdmin()` in every page/action; proxy only refreshes sessions                                     | `apps/admin/src/lib/auth.ts`            |

## Open business decisions (needed before the phases noted)

1. ~~**Launch country and currency**~~ — decided: Pakistan, PKR (2026-11-05). Tax rate (`tax_bps`, currently 8%) still needs confirming for the province.
2. **Online payment provider** for that country (Phase 6). COD works without one.
3. **Rider pay model** — implemented as `rider_base_fee` + `rider_per_km_fee` × store-to-customer distance (dev project: Rs 250 flat, per-km 0). Incentives, tips and peak pay are undecided.
4. **Merchant payout schedule** (weekly/bi-weekly) and minimum payout (Phase 5).
5. **Apple/Google developer accounts** and final bundle IDs (`com.oyoofoods.*` are placeholders) (Phase 7).

## Phase checklist

### Phase 1 — Foundation ✅

- ✅ Repository inspected; docs created (`docs/*.md`)
- ✅ Monorepo: pnpm workspaces, Turborepo, TypeScript 6, ESLint 10 (flat config), Prettier
- ✅ Shared packages: `theme`, `types`, `domain`, `validation`, `config`, `api-client`, `ui`
- ✅ Design system with #FF322E, WCAG contrast tests
- ✅ Original logo mark (SVG) + generated app icons, adaptive icons, splash images
- ✅ App shells: customer, rider, merchant (Expo SDK 58 / Expo Router) and admin (Next.js 16)
- ✅ Environment handling: `.env.example` files, zod-validated public env, guard against secrets in public prefixes
- ✅ Supabase project config (`supabase/config.toml` generated by CLI 2.122, auth hardened)
- ✅ Migrations: 8 files, 41 tables, enums, helpers, RPCs, storage buckets
- ✅ Auth & roles: sign-up trigger, role table, admin bootstrap, suspension, rider approval, store approval
- ✅ RLS on every table + storage policies; privilege lockdown for client roles
- ✅ Order state machine (SQL-enforced, TS mirror, sync test) with merchant/customer/admin RPCs
- ✅ Development seed (demo accounts, stores, menus, promo)
- ✅ Tests: 84 passing at end of Phase 1 (123 at end of Phase 2: 93 database, 30 unit)
- ✅ Builds: admin `next build`; customer/rider/merchant Metro Android bundles
- ✅ Migrations applied to hosted dev project `jidvzjxibmksttrictbt` (2026-10-29, SQL Editor; recorded in
  `supabase_migrations.schema_migrations`). Live API checks: anon reads only public tables; privileged RPCs and the
  `private` schema are not callable; storage buckets present
- ⬜ CLI link (`npx supabase link`, needs DB password) so future migrations use `db push`
- ⬜ On-device run of the three apps (requires a simulator/device or Expo Go; not available in this environment)

### Phase 2 — Customer ordering ✅ (backend + app; on-device check pending)

- ✅ Onboarding/welcome screens (first launch), guest browsing (home, search, store, cart)
- ✅ Address management: GPS pin (permission-aware), device reverse-geocode prefill, default/select/delete
- ✅ Home: delivery location selector, categories, top rated, nearby/all restaurants, closed-state badges
- ✅ Promotional banners — admin-managed home banners with schedules (Phase 11, Dashboard → Home banners)
- ✅ Search: store and dish names, category filter, open-now, sort (recommended/rating/nearest/fastest)
- ✅ Store page with hours and minimum order; product sheet with variants, add-on min/max rules, notes, quantity
- ✅ Cart: single store (explicit "start new cart" confirmation), persisted on device, merges identical lines
- ✅ `quote_order` RPC: all prices/fees/tax/discount from DB rows; all problems returned at once
- ✅ `place_order` RPC: idempotent (advisory lock + unique key), promo/stock row locks, COD only, rate limit
  (5 orders / 10 min), snapshots, history, cash payment row, secure 4-digit delivery code, merchant in-app alert
- ✅ Orders tab (paginated), order detail with live updates (Realtime, RLS-scoped), timeline, delivery code,
  cancellation within window, reorder
- ✅ `list_stores` RPC: open-first ordering, distance, fee estimate, ETA, delivery-area filtering
- ✅ Tests: 35 new database tests (checkout/quote/promo/stock/idempotency/permissions/discovery) and
  4 domain tests for option rules
- ✅ **Acceptance verified on the hosted dev project (2026-10-30):** signed in as a real customer, quoted and
  placed COD order OY100001 (total 2673 = quote), same-key retry returned the same order, client-sent price
  ignored, delivery code and cash payment row created, order cancelled and test address removed
- ⬜ On-device walkthrough with Expo Go (needs a phone; see DEPLOYMENT.md)
- Demo catalog on dev project: `supabase/seed-demo-catalog.sql` (no user accounts); remove with
  `seed-demo-catalog-remove.sql`. Its service area is centred on placeholder coordinates.

### Phase 3 — Merchant workflow ✅ (backend + app; on-device check pending)

- ✅ Store registration (GPS pin, device timezone, pending until approved), multi-store switcher
- ✅ KYC document upload to the private bucket; admin review RPC + admin Stores page with signed links
- ✅ Store settings, open/closed switch, temporary pause (30 min / 1 h / 3 h), opening-hours editor
  (`merchant_set_store_hours`, overnight slots), logo/cover upload (resized on device to ≤1200 px JPEG)
- ✅ Image URLs restricted to the store's own `public-media/stores/{id}/` folder (DB trigger)
- ✅ Menu: categories (add/rename/hide/reorder/delete), products with options and extras groups saved
  atomically (`merchant_save_product`, stable ids), availability switch, stock, archive (history kept)
- ✅ Incoming orders via Realtime with vibration alert; New / In progress / Past; accept with prep time,
  reject/cancel with required reason, preparing, ready for pickup; state machine blocks "delivered"
- ✅ Customer in-app notification on every merchant/admin status change
- ✅ Sales: today / 7 / 30 days, delivered sales, commission, net, refunds, pending settlement, payouts
- ✅ Roles: owner/manager edit menu, settings and sales; staff view orders and process them (read-only menu)
- ✅ Admin: Stores page (filter by status, search, pagination, approve/reject/suspend with note, document review)
- ✅ Tests: 14 new database tests; 3 money-input tests (string-based price parsing)
- ✅ **Acceptance verified on the hosted dev project (2026-10-30):** test merchant registered
  "Oyoo Test Kitchen", uploaded logo and document, built a menu with options and required extras; admin
  approved; customer placed OY100002 (3380); merchant accepted (15 min) → preparing → ready; "delivered" refused;
  customer received three notifications; order then cancelled by admin as cleanup
- ⬜ On-device walkthrough with Expo Go
- ✅ Push alerts for new orders: each new order notifies the restaurant team and is queued for push (Phase 6);
  real pushes on phones still need the Expo/FCM/APNs credentials listed under Phase 6
- ✅ Merchant staff invitations (owners adding managers/staff) — done in migration 018 (Team screen)

### Phase 4 — Rider workflow ✅ (backend + app; on-device check pending)

- ✅ Rider onboarding: vehicle type and plate (validated), KYC documents to the private bucket, approval status;
  admin Riders page (filter, search, approve/reject/suspend with note, document review with signed links)
- ✅ Online/offline (`rider_set_online`, needs location and vehicle); foreground location sharing at the
  configured interval (`rider_update_location`); going offline returns a pending offer to dispatch
- ✅ Dispatch: when the merchant accepts, the order is offered to the nearest online, approved, idle rider
  with a fresh location inside `dispatch_radius_meters` (default 7 km). One offer at a time per order and per
  rider (partial unique indexes); offers expire after `rider_offer_timeout_seconds`; decline/expiry/release moves
  to the next rider, never back to one who passed. Expiry runs on every rider poll and every 30 s via pg_cron
- ✅ Offers show a summary only (store, distance, fee, cash to collect); customer name, phone and address
  become visible after accepting (`private.is_assigned_rider` no longer includes offers)
- ✅ Delivery steps: arrived at restaurant → pickup (only when ready) → on the way → arrived → complete with
  the customer's 4-digit code (wrong attempts counted, locked after 5); release before pickup and failed
  delivery after pickup, both with a required reason. Admin reassignment RPC `admin_assign_rider`
- ✅ Settlement on delivery (rider, admin or any path): commission record and balanced ledger
  (cash/payment clearing −total, merchant net, platform-funded discount reimbursement, rider fee, platform
  remainder); COD payment marked succeeded. Merchant/admin cancellation releases the rider with a notification
- ✅ Rider app: Deliveries (online switch, offer card with countdown and vibration, current delivery),
  Delivery screen (directions via Google Maps link, call buttons, items, cash alert, code entry, problem
  reporting), Earnings (today/week/month, cash in hand, unpaid earnings, history), Account, onboarding
- ✅ Tests: 17 new database tests (dispatch, privacy, expiry, race, OTP lockout, settlement, access); rider fee
  SQL/TS parity; vehicle validation
- ✅ **Acceptance verified on the hosted dev project (2026-10-30):** test rider approved by admin went online
  near Oyoo Test Kitchen; OY100003 offered only after the merchant accepted, accepted, pickup refused until
  ready, picked up, on the way, wrong code rejected, correct code delivered; ledger cash −1868 / merchant 1275 /
  rider 250 / platform 343 (sum 0). OY100004–5 were delivered the same way while capturing screenshots
- ✅ Background location while delivering — done in Phase 10 (see below); needs a development/store build
- ✅ Rider cash deposits and payouts (admin finance, Phase 5); pay for failed deliveries is an admin decision
- 🟡 Customer-side rider tracking: the rider card shows distance and "about N min away" (Phase 15); a map view
  needs a restricted Google Maps key (Phase 6)
- ⬜ On-device walkthrough with Expo Go

### Phase 5 — Admin dashboard ✅

- ✅ Overview: gross order value, platform net revenue, commission, average order value, orders and
  completion, new customers, riders online, outstanding rider cash, revenue breakdown, daily chart, top
  stores (24 h / 7 d / 30 d) via `admin_dashboard_metrics`; "needs attention" queues link to filtered pages
- ✅ Orders: filters (in progress, waiting for restaurant, without rider, delivered, problems), search,
  detail with items, money, status history and delivery attempts; status override with required reason
  (allowed admin transitions only); assign/reassign a rider (nearest available first) or automatic dispatch
- ✅ Stores (approval, documents, per-store commission override) and Riders (approval, documents)
- ✅ Users: role filters, search, suspend with reason / reactivate (admins cannot suspend themselves)
- ✅ Finance: restaurant and rider payouts for a finished period (no overlaps; pending → processing → paid
  with transfer reference, failed/cancelled); rider cash in hand with deposit recording (ledger
  `cash_clearing` → `platform_cash`, cannot exceed what the rider holds, rider notified)
- ✅ Promotions: percentage/fixed codes, caps, minimum order, store scope, platform- or store-funded,
  schedule, usage limits; pause/activate
- ✅ Delivery areas: create/edit centre, radius, max distance, fee rules, free-delivery threshold; stores
  are re-attached to the nearest active area automatically when areas change
- ✅ Settings: tax, service fee, default commission, rider pay, dispatch radius, offer timeout, location
  intervals, cancel window; store categories. Every change is audited
- ✅ Support: tickets (reply, internal notes, status, priority, assign to me; customer notified of replies)
  and review moderation (hide/show, store rating recalculated)
- ✅ Audit log viewer with action filter and pagination
- ✅ Tests: 7 new database tests (metrics, deposits, payouts, status rules, area reassignment, support,
  moderation). Migration 013 applied to the hosted dev project; security advisor clean
- ✅ Refunds (admin request and completion, Phase 6; sending them through Safepay needs the sandbox keys); in-app
  help forms that create tickets (Phase 7)
- ✅ Admin E2E tests with Playwright (Phase 7)

### Phase 6 — Integrations 🟡 (built and tested; provider accounts pending)

- ✅ Online payments with **Safepay** (chosen 2026-10-30): `place_order` online path (`pending_payment`), Edge Functions
  `payments-start` (tracker for the stored amount), `payments-return` (HMAC-SHA256 redirect check) and `payments-webhook`
  (HMAC-SHA512, deduplicated in `payment_events`); service-role-only `payment_*` RPCs; exact amount match; restaurant
  alerted only after payment; 30-minute expiry releases stock and promo usage; payments for expired or later
  cancelled/rejected orders queue a full refund. Customer app: card/wallet option, in-app browser checkout, "Pay now"
  retry, payment status on the order
- ✅ Refund workflow: admin requests (amount, reason, who pays) and completes with the provider/cash reference; ledger
  balanced for delivered orders; restaurant-charged refunds reduce payouts; customer notified
- ✅ Push notifications: `usePushNotifications` in all three apps (permission, Expo token, tap to open), token removed on
  sign-out; `push_outbox` + pg_net send to Expo per app; a results job retries and prunes dead tokens. Pipeline verified
  against Expo from the hosted DB
- ✅ Maps/geocoding: provider abstraction (Google with a key, device geocoder without); "find typed address" with an
  approximate-pin label; customer rider tracking (first name, vehicle, distance, freshness, open in maps)
- ✅ Tests: 12 database tests (online checkout, permissions, dedupe, expiry, refunds, ledger, push queue, tracking) and 6
  Safepay helper tests (signatures computed with Node crypto the way Safepay's SDK does). Edge Functions type-checked
  with Deno
- ✅ Migrations 014–015 applied to the hosted dev project; pg_cron jobs for expiry and push results; advisor clean
- ⬜ Safepay sandbox run (needs your sandbox keys and `supabase login` to deploy the functions); confirm amount units and
  webhook field names, then enable online payments in admin settings
- ⬜ Real pushes on phones (needs an Expo account / `eas init`, FCM and APNs credentials, a development build)
- ⬜ In-app map view (needs a restricted Google Maps key)

### Phase 7 — Hardening ✅ (device runs and launch accounts pending)

- ✅ Rate limiting (migration 016): fixed-window counters per user/IP (`private.check_rate_limit`) on quotes and promo
  attempts, wrong delivery codes per rider, device tokens, support tickets and messages, addresses, KYC documents,
  menu categories and error reports; checkout keeps its 5-per-10-minutes limit
- ✅ Error monitoring without a third-party account: `ErrorReporter` (render + uncaught errors) in all apps, admin error
  boundary, `report_client_error` → `client_errors`, admin → Errors page grouped by fingerprint; 30-day retention
- ✅ In-app help: customers create tickets (also from an order), follow the conversation and reply; replies reopen
  resolved tickets; closed tickets are read-only
- ✅ Admin E2E (Playwright, `pnpm --filter @oyoo/admin e2e`): 18 tests green against the hosted dev project
- 🟡 Mobile E2E (Maestro flows for customer order, merchant accept, rider offer) — written, need a device/emulator
- ✅ Performance advisor clean (migration 017 splits overlapping RLS policies); security advisor clean
- ✅ Hosted schema matches the repository (17 migrations); ledger balanced. Full dump/restore drill needs Docker or the
  Supabase dashboard (docs/PRODUCTION_READINESS.md)
- ✅ Production readiness review: docs/PRODUCTION_READINESS.md (checklist, accounts needed, drill, monitoring)
- ✅ Admin MFA — done in Phase 8
- ⬜ Sentry for native crashes (optional; needs a DSN)

### Phase 8 — Launch gaps ✅ (started 2026-10-30)

Features found missing after Phase 7 that need no outside accounts.

- ✅ Ratings and reviews (migration 018): `submit_review` (delivered orders, 14 days, one per order), restaurant
  rating and rider rating averages, public `store_reviews` (first names only), restaurant replies
  (`merchant_reply_review`) and a review alert to owners/managers. Customer app: rate on the delivered order,
  reviews under the store menu. Merchant app: Reviews screen with replies. Rider app: own rating in Account
- ✅ Notifications inbox in all three apps (bell with live unread badge, list, tap to open, marked read on view);
  types split per app exactly as push notifications are
- ✅ Restaurant team: owners invite managers/staff by email (`store_invitations`, 7-day expiry, no account
  enumeration), invitees accept in the merchant app (also from a customer/rider account, which gains the merchant
  role), owners change roles or remove members; audited
- ✅ Admin two-step verification (TOTP): set up with a QR code, code on every sign-in once enrolled, Security page;
  "require for all admins" can only be switched on from a verified session, and the database then refuses admin
  access to password-only sessions (`private.is_admin()` checks `aal2`). TOTP verified live on the hosted project
- ✅ Tests: 5 database tests (reviews, team, MFA enforcement); admin E2E now 19 tests and signs in once (Supabase rate-
  limits repeated sign-ins)
- ✅ Help & support in the rider and merchant apps (support list, new request and conversation screens)
- ✅ Rider background location during deliveries (done in Phase 10; needs a development build and store review)

### Phase 9 — Store compliance and support everywhere ✅ (2026-10-30)

- ✅ In-app account deletion in all three apps (Google Play and App Store requirement), migration 019:
  `delete_my_account('DELETE')` removes addresses, device tokens, location, notifications, team memberships and rider
  KYC rows; anonymizes the profile, review comments, the user's support messages and contact details on their orders
  (order totals and the ledger stay for accounting); makes sign-in impossible (anonymized email, no password, social
  identities and sessions removed, banned). Refused with a reason while an order, delivery or refund is in progress,
  for restaurant owners and for admins. Verified live: sign-in and the old refresh token are refused afterwards
- ✅ Help & support in the rider and merchant apps (shared screens in `@oyoo/ui`, app-specific topics); tickets record
  their app and replies notify that app (`rider.support_reply`, `store.support_reply`); admin support list shows the app
- ✅ Legal links: privacy policy, terms and support email set in admin → Settings, shown on sign-up ("By creating an
  account you agree…"), Account screens and the delete-account screen
- ✅ Fixed duplicate screen declarations left by an earlier patch (notifications/team/reviews) in the app layouts
- ✅ Tests: 4 database tests (deletion, refusals, anonymous calls, per-app support replies)
- ✅ KYC files and avatars of deleted accounts are queued (Phase 10, `storage_cleanup_queue`) and removed by an admin
  from Security → Privacy cleanup in the dashboard (Storage API)
- 🟡 Draft privacy policy and terms at `/legal/privacy` and `/legal/terms` on the admin site (Phase 30), written from
  how the apps work; company details and the liability section need the client and a lawyer, then enter the URLs in
  admin Settings

### Phase 10 — Privacy cleanup, background tracking, favourites ✅ (2026-10-30)

- ✅ Storage cleanup queue (migration 020): removed KYC documents and deleted users' avatar/document folders are queued
  automatically; admin → Security → "Privacy cleanup" deletes the files through the Storage API (admin-only delete
  policies on the `documents` and `avatars` buckets). Closes the Phase 9 gap
- ✅ Rider background location during deliveries: `expo-task-manager` task started on accepting a delivery and stopped
  when it ends or the rider signs out; "Allow all the time" is asked only then; Android foreground-service
  notification "Delivery in progress"; iOS background location mode. Needs a development/store build to run (Expo Go
  and web cannot); store review needs the justification in docs/DEPLOYMENT.md
- ✅ Favourite restaurants: heart on the store screen, "Your favourites" on home (favourites that deliver to the current
  location); private per customer, only public stores, throttled
- ✅ Tests: 3 database tests (cleanup queue, admin-only file deletion, favourites)

### Phase 11 — Scheduled orders, home banners, reports ✅ (2026-10-30)

- ✅ Scheduled orders (migration 021): customers choose "as soon as possible" or a time 45 minutes to 7 days ahead
  (slots follow opening hours, `@oyoo/domain` `deliverySlots`/`isOpenAt` mirror `is_store_open`); a closed-now store
  can take orders for an open time; `quote_order`/`place_order` gain `p_scheduled_for`; the restaurant sees the due
  time, gets a "start preparing" reminder (due − prep time − 15 min, pg_cron every minute) and a rider is offered the
  order 25 minutes before it is due
- ✅ Home banners: admin → Home banners (image upload to `public-media/banners`, open a restaurant or show a promo
  code, start/end time, order, show/hide); customer home carousel; audited, admin-only writes
- ✅ Reports: admin → Reports with preview and CSV downloads for orders, restaurant earnings, rider earnings and
  payouts (admin timezone, major-unit amounts, UTF-8 BOM for Excel, CSV-injection safe)
- ✅ Tests: 4 database tests (schedule window, closed-now vs closed-then, delayed dispatch and reminder, banner
  visibility/permissions), 3 domain tests (opening hours, slots); admin E2E 22 tests incl. CSV downloads
- ✅ Urdu language — Phase 12

### Phase 12 — Urdu language ✅ (2026-11-04)

- ✅ `@oyoo/ui` i18n: `I18nProvider` (English/اردو, first run follows the phone language, the choice is remembered
  in SecureStore), `useT()`/`useI18n()`, `{placeholder}` and `_one`/`_other` plurals, English fallback for any
  missing key, `LanguageSwitch` on each app's account screen
- ✅ Urdu text aligns right (`AppText`, and `TextField` except email, phone, number and password fields, which stay
  left-to-right); the layout itself is not mirrored, so no app restart is needed when switching
- ✅ Shared screens translated (sign-in/up, password reset, access gate, order/approval status badges, notifications,
  support, account deletion, legal links); each app has `src/i18n/en.ts` + `ur.ts`, with the Urdu dictionary typed
  against the English keys so a missing translation fails the typecheck
- ✅ Customer, merchant and rider apps fully translated; the admin dashboard stays English
- ✅ Tests: translate helper and English/Urdu placeholder parity for the shared dictionary
- Not translated: restaurant menu content, which restaurants enter themselves (server messages: Phase 13)

### Phase 13 — Server messages in Urdu ✅ (2026-11-06)

- ✅ Notifications and pushes in the reader's language (migration 023): the apps save the chosen language on the
  profile (`profiles.locale`, synced on sign-in and on every switch); a trigger rewrites each notification for Urdu
  readers from the fixed English templates (order updates, new orders, scheduled reminders, rider offers and
  cancellations, refunds, cash deposits, reviews, team, support replies). Names, order numbers, reasons, support
  replies and review comments stay as written; unknown messages stay English
- ✅ Error messages in Urdu: `localizeMessage` in `@oyoo/ui` covers database errors, checkout problems, sign-in errors
  and form validation that customers, restaurants and riders can see; `Alert`, `ErrorState` and `TextField` show
  them in the app language. A test fails if a dictionary entry no longer matches a real English message
- ✅ Phone hint uses a Pakistani example (+923001234567)
- ✅ Tests: 5 database tests (locale permissions, translated status update with reason, templates, free text), 1
  dictionary-vs-source check, 3 unit tests. Migration 023 applied to the hosted dev project
- Notifications received before switching language stay in the old language; admin-only errors stay English

### Phase 14 — Customer–rider chat ✅ (2026-11-06)

- ✅ Order chat (migration 024): `order_messages` (1–500 characters), written only through `send_order_message`
  while a rider is assigned and the order is on its way (accepted → on the way); read-only afterwards. Readable by
  the customer, the riders who accepted the order and admins (RLS); no phone numbers are exchanged
- ✅ Each message notifies the other side in-app and by push (`order.message` / `delivery.message`, Urdu titles
  for Urdu readers); tapping opens the chat. Unread counts and "Seen" via `mark_order_messages_read`; live updates
  through Realtime; 30 messages per 10 minutes per person; messages deleted after 30 days (daily pg_cron job)
- ✅ Apps: shared `OrderChatScreen` in `@oyoo/ui` with quick replies ("I am at the gate", "Please share a
  landmark"…); customer "Message rider" on the rider card, rider "Message customer" on the delivery screen, both
  with an unread count; English and Urdu
- ✅ Tests: 5 database tests (both directions + notifications, read marking, outsiders and direct writes refused,
  closed before pickup assignment and after delivery, length and Urdu title). Migration 024 applied to the hosted
  dev project (Realtime publication, cron job and RLS verified)
- ⬜ On-device check of the chat screen (needs a phone or emulator with an active delivery)

### Phase 15 — Delivery estimate and late alerts ✅ (2026-11-06)

- ✅ `orders.estimated_delivery_at` (migration 025), kept by a trigger: on placing (prep time + travel + 5 min, or the
  scheduled time), when the restaurant accepts (ready time + travel + 5 min, never before a scheduled time) and at
  pickup (now + travel). Travel is 4 min/km, shared by SQL (`private.travel_minutes`) and `@oyoo/domain`
  (`travelMinutes`, parity test); existing open orders were given an estimate
- ✅ Late alerts (pg_cron every minute, once per order): restaurant team when 10 minutes past the ready time
  (`store.order_late`; scheduled orders count from when they must leave); customer apology when 10 minutes past
  the delivery estimate (`order.late`). Both in the reader's language
- ✅ Customer app: "Arriving around 7:40 PM" on the order, "Running a little late…" once late, and "about N min
  away" on the rider card after pickup (fresh rider position). Merchant app: "Running late" badge in the orders list
- ✅ Urdu notification texts moved from the function body to `private.notification_texts_ur` (later phases add rows)
- ✅ Tests: 6 database tests (estimate at each stage, scheduled orders, alerts once only, no alert for scheduled or
  delivered orders, Urdu apology, SQL/TS travel parity), 4 domain tests. Migration 025 applied to the hosted dev
  project

### Phase 16 — Weak and lost connections ✅ (2026-11-06)

- ✅ Every Supabase request goes through `createResilientFetch` (`@oyoo/api-client`): 20 s to start answering
  (90 s for Storage uploads); reads (GET/HEAD) are retried twice after a lost connection, a time-out or a gateway
  error (502/503/504/520), waiting 0.7 s then 2 s. Writes are sent once. PostgREST's own retries are switched off
  so a read is not retried by two layers
- ✅ Clear messages: "Network error…" for no connection, "The connection is too slow…" for time-outs, both in Urdu
- ✅ "No internet connection" notice at the top of the customer, rider and restaurant apps, shown when a request
  cannot reach the server; it checks again every 6 s, on returning to the app, on tapping Retry and when the
  browser reports a connection, then disappears. `useOnReconnect` reloads screens once the connection is back
  (customer home, orders and order, rider work, restaurant orders, which may have missed Realtime events)
- ✅ Customer app keeps the last good copy on the phone (AsyncStorage) of the home screen (per delivery area), the
  orders list, open orders, addresses and public settings; when loading fails the saved copy is shown with
  "You are seeing what was saved at 8:40 PM". Orders and addresses are removed on sign-out
- ✅ Checkout: after a connection error the app says that placing the order again is safe, and keeps the order's
  idempotency key on the phone, so the same cart after an app restart still cannot create a second order
- ✅ Rider app: background checks on a weak signal keep the delivery on screen without repeating error messages
- ✅ Tests: 7 unit tests (retry of reads, writes sent once, retry limit, gateway errors, time-out not counted as
  offline, caller cancel, message mapping). Checked in the browser with the connection switched off and on (English
  and Urdu)
- ⬜ On-device check on a slow mobile network; no database change in this phase

### Phase 17 — Rider tips ✅ (2026-11-11)

- ✅ Customers can add a tip at checkout: No tip, Rs 50, 100, 150 or 200 ("Your rider gets the whole tip").
  The database accepts whole rupees up to Rs 1,000 (migration 026, `orders.tip_amount`); the tip is part of the
  order total, so cash orders collect it with the rest and online payments include it. Shown as "Rider tip" on the
  bill and in the admin order page
- ✅ On delivery the whole tip goes to the rider's ledger as its own line (`entry_type = tip`), with no commission;
  the restaurant's and the platform's shares are unchanged. If no rider delivered (an admin closed the order) the
  tip stays with the platform and can be refunded. Cancelled orders refund the full payment, tip included
- ✅ Rider app: "+ Rs 100 tip from the customer" on the offer and the delivery screen, "Including Rs 300 in tips" in
  earnings, and a "You got a tip" notification (Urdu for Urdu readers) that opens earnings. Rider payouts record
  delivery earnings and tips separately; the admin payouts list shows both
- ✅ Tests: 6 database tests (quote and order, limits, total check, ledger split and notification, earnings and
  payout split, no rider and Urdu). Migration 026 applied to the hosted dev project
- Not included: tipping after delivery (needs a separate online payment) and changing a tip after ordering

### Phase 18 — Restaurant deals ✅ (2026-11-11)

- ✅ Owners and managers run one automatic deal per restaurant from the restaurant app ("Restaurant deal"):
  5–50 % off the food, optional minimum order and maximum discount, for 1/3/7/30 days or until switched off
  (migration 027, `store_deals`, `merchant_save_deal`). Staff can see it but not change it
- ✅ The restaurant pays for the deal: commission is charged on the discounted food, as for restaurant-funded promo
  codes. A deal and a promo code never stack; the bigger discount applies and an unused promo code is not counted
  as redeemed, so platform-funded promo reimbursement is unchanged. Orders record `deal_discount`
- ✅ Customer app: "20% off" tag on restaurant cards (home, carousels, search), a "Deals today" row on the home
  screen, a deal banner on the menu with its conditions, "Restaurant deal (20% off)" on the bill, "Add Rs 200 more
  to get 20% off", and a note when the deal or the promo code was the bigger saving. English and Urdu
- ✅ Admin: "Restaurant deals" on the Promotions page with Turn off (reason sent to the owner and managers, in Urdu
  for Urdu readers; the restaurant cannot switch it back on) and Allow deals
- ✅ Tests: 10 database tests (permissions, limits, public visibility, tax and total, minimum and cap, deal vs promo,
  order record without promo redemption, settlement, admin block and notifications). Migration 027 applied to the
  hosted dev project
- Not included: deals on single dishes, "buy one get one", and deals limited to certain hours

### Phase 19 — Orders nobody answers ✅ (2026-11-11)

- ✅ A new order the restaurant does not answer is no longer left waiting (migration 028, pg_cron every minute):
  after 3 minutes the restaurant team gets "Order waiting · OY…"; after the answer time (admin setting
  `merchant_accept_minutes`, default 10) the system cancels it with the reason "The restaurant did not respond
  in time." The existing triggers release stock and promo use and queue a refund for paid online orders; the
  customer is told why (in Urdu for Urdu readers, reason included) and the restaurant gets "Order missed".
  Scheduled orders count from when the kitchen should start
- ✅ Restaurant app: "Auto-cancels in 6 min" on each unanswered order (`answerDeadline` in `@oyoo/domain`, same rule
  as the database, parity test). Customer app: "If the restaurant does not accept within 10 minutes, we cancel the
  order for you and you are not charged" while waiting; the cancellation reason is shown in the app language
- ✅ Admin: "Orders needing action now" on the overview (restaurant has not answered, no rider 10 minutes after
  accepting, more than 10 minutes late), linking to each order; answer time editable in Settings
- ✅ Tests: 8 database tests (quiet first 3 minutes, one reminder, cancel with reason and notifications, setting,
  scheduled orders, Urdu, SQL/TypeScript parity, attention list and admin-only), 3 domain tests. Migration 028
  applied to the hosted dev project

### Phase 20 — Sold out for today ✅ (2026-11-11)

- ✅ Switching a dish off in the restaurant app now means "sold out for today": it comes back on sale by itself
  when the restaurant next opens (its first opening time on a later day, or 06:00 local time without opening
  hours; pg_cron every 5 minutes, migration 029). "Keep off" leaves it off until switched on again
- ✅ Kitchen staff can mark dishes sold out or back on sale (`merchant_set_product_availability`); everything else
  about a dish is still edited only by owners and managers
- ✅ Customers see "Sold out · back Thu 11:00" on the menu instead of a plain "Sold out"; English and Urdu
- ✅ Tests: 6 database tests (next opening with and without hours, across closed days and time zone; staff allowed,
  outsiders and customers refused, staff still cannot edit the dish; visible to customers; return job; keep off and
  switching on early). Migration 029 applied to the hosted dev project

### Phase 21 — Announcements ✅ (2026-11-11)

- ✅ Admins send a short announcement (title up to 80 characters, message up to 300) to all customers, all riders,
  all restaurant teams or everyone, from the new Announcements page (migration 030, `admin_send_announcement`).
  It appears in each app's notification list with a megaphone icon and is pushed like any notification
- ✅ An optional Urdu title and message go to people who use the app in Urdu; suspended and deleted accounts are
  skipped; at most 5 announcements an hour per admin; every send is recorded with its recipient count and audited
- ✅ Tests: 4 database tests (audiences and app types, Urdu text, suspended skipped, recipient count, input checks,
  admin only, hourly limit). Migration 030 applied to the hosted dev project

### Phase 22 — Kitchen busy mode ✅ (2026-11-11)

- ✅ During a rush any team member taps "+10", "+20" or "+30" above the orders in the restaurant app to add that
  many minutes to the preparation time for an hour (the database also accepts 30 or 120 minutes; migration 031).
  The minutes are added to `prep_time_minutes` itself, so the restaurant list, checkout estimate, delivery
  estimate, scheduled reminders and the answer clock all follow; it ends by itself (pg_cron every minute) or with
  "End now", restoring the normal time exactly. The normal time cannot be edited while busy
- ✅ Customers see "The kitchen is very busy right now…" on the menu; English and Urdu
- ✅ Tests: 5 database tests (team members only, allowed values, no stacking, visible to customers, edit guard and
  no direct writes, early and automatic end). Migration 031 applied to the hosted dev project

### Phase 23 — Order again ✅ (2026-11-16)

- ✅ Home screen "Order again" row for signed-in customers: the latest delivered order from each of up to 6
  restaurants, with items and total; tapping the card opens the order, "Order again" refills the cart
- ✅ Reordering checks today's menu (`planReorder` in `@oyoo/domain`): dishes, options or extras that were removed or
  are unavailable are left out ("2 dishes from your last order are not available today…" in the cart) and prices are
  today's; checkout still re-prices on the server
- ✅ When the cart holds another restaurant's items, the app asks "Replace them with this order?" instead of only
  refusing (new cart `fill`); the order screen uses the same `ReorderButton`. English and Urdu
- ✅ Tests: 2 domain tests (today's prices; removed or unavailable dishes, options and extras). Checked in the
  browser with the demo customer (row shown, order back in the cart). No database change

### Phase 24 — Report a problem with an order ✅ (2026-11-16)

- ✅ Up to 48 hours after delivery the customer can report one problem per order from the order screen: missing
  items, wrong items, food quality, damaged or spilled, very late, rider, or something else; item problems name the
  items and how many, with an optional note (migration 032, `report_order_issue`)
- ✅ The database works out a suggested refund from what was paid for the items named (none for late, rider or
  other), opens a high-priority support ticket with a summary, and tells the restaurant team ("Problem reported ·
  OY…", Urdu for Urdu readers)
- ✅ Admin order page: "Problem reported by the customer" with the items, note, suggested refund (prefilled in the
  refund form) and a link to the ticket; "Close report" (sorted out / not upheld) sends the admin's note to the
  customer. The customer's order screen shows the report and its outcome
- ✅ Tests: 4 database tests (report with refund, ticket and restaurant notice; access for team and strangers; one
  per order, customer only, 48-hour window; item checks and no refund for late; admin-only closing, once, Urdu
  outcome). Migration 032 applied to the hosted dev project
- Not included: photos with a report (needs a customer upload bucket) and automatic refunds

### Phase 25 — Sales insights for restaurants ✅ (2026-11-16)

- ✅ The restaurant app's Sales tab (owners and managers) now shows, for today, 7 or 30 days: the 5 best-selling
  dishes with quantity and takings, the busiest hours of the day (restaurant-local time, as bars), the average time
  from accepting an order to ready, the rating and number of reviews, and the problems customers reported by kind
  (migration 033, `merchant_sales_insights`). Only delivered orders count towards dishes and hours
- ✅ Tests: 2 database tests (ranking, local hours, cancelled orders left out, kitchen time, rating and problems;
  owners and managers only). Migration 033 applied to the hosted dev project
- ✅ Fix found while checking this in the browser: the restaurant app crashed on web ("cannot add
  `postgres_changes` callbacks after `subscribe()`") because several notification bells shared one Realtime channel
  name. Every Realtime channel in the apps now has a unique name per subscription

### Phase 26 — Smoke tests for the three apps ✅ (2026-11-16)

- ✅ New workspace package `@oyoo/e2e` (Playwright, local Chrome): one test per app signs in with a demo account on the
  dev project and opens every main screen of the web build — customer: home, a restaurant menu, Search, Orders,
  Account, notifications, addresses, support, cart; restaurant: Orders, Menu, Store, Sales, deal, hours, team,
  notifications, support; rider: Deliveries, Earnings, Account, notifications, support, vehicle, documents. A test
  fails on an uncaught JavaScript error or the apps' "Something went wrong on this screen"
- ✅ Read-only: nothing is ordered, saved or switched on. Accounts come from `E2E_CUSTOMER_*`, `E2E_MERCHANT_*` and
  `E2E_RIDER_*` (an app without one is skipped); the Expo web servers on ports 8081–8083 are started or reused.
  Run with `pnpm --filter @oyoo/e2e e2e` (not part of `pnpm check`, which needs no servers or accounts)
- ✅ All three pass against the dev project. Checked that the restaurant test catches the Phase 25 Realtime crash
  when it is put back (it fails with "error screen on Menu tab")
- Note: the Expo web servers must be started from `C:\…` (upper-case drive). Started from `c:\…`, Metro builds
  paths like `c:\C:\…` and the page stays blank

### Phase 27 — Rebrand and a richer customer app ✅ (2026-11-21)

- ✅ Client feedback: the brand name is **Oyoo Food** (was "Oyoo Foods") and the primary colour is **#FF5D00**. The
  palette, app names, icons, splash screens, notification colour and admin dashboard follow; the darker shade used
  for links is #B84300 (5.5:1 on white; theme test added). Database messages still say "Oyoo Foods" (next step)
- ✅ Customer home in a food-delivery style: orange header with location, favourites, cart (with count) and
  notifications, a slim 42 px search bar and a greeting beside a plate of food; a white sheet with four service
  doors with photos — Food, **Oyoo Mart** (the new "Grocery & Mart" category), Offers and Top rated; categories as
  round food photos; big coloured deal cards; and a "Save 20% · Hurry! Limited time offer" bar with a live countdown
- ✅ Welcome/splash: orange screen with turning plates of food, the logo and "Start ordering". Sign-in, sign-up and
  password screens in all three apps: orange header with plates of food and the logo above a white form sheet
- ✅ Search: slim pill search field; "Offers" and "Favourites" filters (opened from the home tiles and heart)
- ✅ Food photos are bundled in `packages/ui/assets/food` (TheMealDB / TheCocktailDB, see SOURCES.txt) — **replace
  them with licensed or own photography before launch**
- ✅ Checks 34/34; smoke tests pass for all three apps; checked in English and Urdu in the browser

### Phase 28 — Brand name in database messages; security updates ✅ (2026-11-21)

- ✅ Migration 034: every message the database sends says "Oyoo Food" (image checks, cash deposit notice, deal
  messages, Urdu templates); a test fails if any function keeps the old name. Payment return page renamed too
- ✅ Next.js 16.4.3 → 16.4.6 (moderate advisories), Expo packages to SDK 58's recommended versions, node-forge pinned
  to a patched release; the one remaining advisory (minimatch) is inside Expo's command-line tool only

### Phase 29 — Restaurant page header ✅ (2026-11-21)

- ✅ Cover photo (or a plate of food on the brand gradient), logo, name and address on a rising card, quick facts
  (open/closed, rating, prep time, minimum order), the deal banner and section tabs that jump through the menu

### Phase 30 — Oyoo Mart demo store and legal page drafts ✅ (2026-11-21)

- ✅ Dev project: "Oyoo Fresh Mart" in the Grocery & Mart category with 18 products in four sections (dairy and eggs,
  bakery, fruit and veg, pantry), product photos, cover and logo; its owner account is kept with the demo logins
- 🟡 Draft privacy policy (`/legal/privacy`) and terms (`/legal/terms`) on the admin site, describing how the apps
  actually handle data; company details and liability need the client and a lawyer

## Blocked / needs credentials

| Item                    | Needed                                                                                   | Impact                                              |
| ----------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Hosted Supabase project | Dev project connected; CLI link still needs DB password; staging and prod projects later | `db push` workflow                                  |
| Email delivery          | Custom SMTP (Supabase's built-in sender is rate-limited to a few emails/hour)            | Email verification and password reset in production |
| Phone OTP               | SMS provider (Twilio, MessageBird, Vonage…) + launch country                             | Phone verification (Step 5.3)                       |
| Maps                    | Google Maps Platform (or alternative) API key                                            | Phase 6                                             |
| Payments                | Gateway account for launch country                                                       | Phase 6 online payments                             |
| Push                    | Expo account / EAS project ID, APNs key, FCM credentials                                 | Phase 6                                             |
