# Oyoo Foods — Database

PostgreSQL 17 on Supabase. All schema changes are migrations in `supabase/migrations`, applied in filename order.

## Migrations

| File                              | Contents                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `…01_foundation.sql`              | Extensions (`pgcrypto`, `pg_trgm`), `private` schema, enums, `apply_bps`, `haversine_meters`                                                                                                                                                                                                                                                                  |
| `…02_identity.sql`                | `profiles`, `user_roles`, `rider_profiles`, `customer_addresses`, `audit_logs`, auth helpers, sign-up trigger, admin RPCs                                                                                                                                                                                                                                     |
| `…03_catalog.sql`                 | `service_areas`, `store_categories`, `stores`, `store_commission_overrides`, `store_category_links`, `store_members`, `store_hours`, menus, `verification_documents`, `is_store_open`, `register_store`                                                                                                                                                       |
| `…04_orders.sql`                  | `platform_settings`, `promo_codes`, `orders`, `order_items`, `order_item_addons`, `order_status_transitions`, `order_status_history`, `order_delivery_codes`, `delivery_assignments`, `rider_locations`, transition RPCs                                                                                                                                      |
| `…05_finance.sql`                 | `payments`, `payment_events`, `refunds`, `commission_records`, `financial_ledger_entries`, `merchant_payouts`, `rider_payouts`, `post_ledger_transaction`                                                                                                                                                                                                     |
| `…06_engagement.sql`              | `promo_redemptions`, `reviews` (+ rating aggregate trigger), `notifications`, `device_tokens`, `support_tickets`, `support_ticket_messages`                                                                                                                                                                                                                   |
| `…07_rls.sql`                     | Privilege lockdown, RLS enablement and policies for every table, config audit triggers, `register_device_token`                                                                                                                                                                                                                                               |
| `…08_storage.sql`                 | Buckets `public-media`, `avatars`, `documents` with size/MIME limits and object policies                                                                                                                                                                                                                                                                      |
| `…09_checkout.sql`                | `list_stores`, `quote_order`, `place_order` (idempotent COD checkout), delivery-fee helper, secure delivery code                                                                                                                                                                                                                                              |
| `…10_realtime.sql`                | Adds `orders`, `order_status_history`, `delivery_assignments`, `notifications` to the `supabase_realtime` publication                                                                                                                                                                                                                                         |
| `…11_merchant.sql`                | Store/product media URL triggers, `merchant_set_store_hours`, `merchant_save_product`, `merchant_sales_summary`, customer status notifications, `admin_review_document`                                                                                                                                                                                       |
| `…12_rider.sql`                   | Rider dispatch (`offer_order`, `dispatch_tick` + pg_cron every 30 s), `rider_get_work`, `rider_set_online`, `rider_update_location`, `rider_respond_to_offer`, `rider_delivery_step`, `rider_complete_delivery` (OTP, 5 attempts), `rider_earnings_summary`, `admin_assign_rider`, delivery settlement (commission record + ledger)                           |
| `…13_admin.sql`                   | `admin_dashboard_metrics`, `admin_rider_balances`, `admin_record_cash_deposit` (`platform_cash` ledger account), `admin_create_merchant_payout`, `admin_create_rider_payout`, `admin_update_payout`, support reply notifications, review/ticket audit triggers, automatic store-to-area reassignment                                                          |
| `…14_integrations.sql`            | Online checkout (`pending_payment`); service-role `payment_prepare_checkout`, `payment_attach_tracker`, `payment_record_event`, `payment_confirm`, `payment_fail`; unpaid-order expiry; stock/promo release; automatic refunds; `admin_request_refund`, `admin_complete_refund`; `push_outbox` and Expo sending via pg_net; `customer_delivery_status`        |
| `…15_pg_net_schema.sql`           | Moves pg_net from `public` to `extensions` (security advisor)                                                                                                                                                                                                                                                                                                 |
| `…16_hardening.sql`               | `private.check_rate_limit` and insert throttles, rate limits on quotes/promos/device tokens/delivery codes, `client_errors` + `report_client_error`, `create_support_ticket`, ticket reopen on reply, pruning job                                                                                                                                             |
| `…17_policy_split.sql`            | Splits `FOR ALL` write policies into insert/update/delete on catalog tables (performance advisor)                                                                                                                                                                                                                                                             |
| `…18_engagement_team_mfa.sql`     | `submit_review`, `merchant_reply_review`, `store_reviews`, rider rating averages, review alerts; `store_invitations` with `merchant_invite_member`, `my_store_invitations`, `accept_store_invitation`, `merchant_team`, `merchant_update_member`; `platform_settings.admin_mfa_required` and `aal2` check in `private.is_admin()`                             |
| `…19_account_deletion_legal.sql`  | `delete_my_account` (anonymize, block sign-in, keep financial records), `platform_settings.privacy_policy_url` / `terms_url` / `support_email`, `support_tickets.app` and per-app support reply notifications                                                                                                                                                 |
| `…20_cleanup_favorites.sql`       | `storage_cleanup_queue` (filled by triggers on document deletion and account deletion), admin-only delete policies on `documents` and `avatars`, `favorite_stores`                                                                                                                                                                                            |
| `…21_scheduled_banners.sql`       | `orders.scheduled_for`, `private.apply_schedule`, `quote_order`/`place_order` with `p_scheduled_for` (place_order re-created from 014), `offer_order` waits for scheduled orders, `remind_scheduled_orders` job, `home_banners` + admin banner image storage policies                                                                                         |
| `…22_pkr_currency.sql`            | Platform currency PKR (column default); one-time conversion of any USD database: all amounts ×100 (cents → paisa, same figure in rupees) and currency columns set to PKR, ledger append-only trigger paused for that rewrite only                                                                                                                             |
| `…23_localized_notifications.sql` | `profiles.locale` (`en`/`ur`, users update their own), `private.notification_text_ur` + BEFORE INSERT trigger on `notifications`: Urdu title/body for Urdu readers from the known English templates (push uses the stored text)                                                                                                                               |
| `…24_order_chat.sql`              | `order_messages` (customer ↔ rider, RLS: customer, accepted riders, admins), `send_order_message` (open only during delivery, rate-limited, notifies the other side), `mark_order_messages_read`, Realtime publication, 30-day pruning job, chat titles added to `notification_text_ur`                                                                       |
| `…25_delivery_eta.sql`            | `orders.estimated_delivery_at` (trigger on insert, status and ready time), `kitchen_late_notified_at` / `customer_late_notified_at`, `private.travel_minutes`, `notify_late_orders` job (every minute), Urdu texts moved to `private.notification_texts_ur`                                                                                                   |
| `…26_rider_tips.sql`              | `orders.tip_amount` (whole rupees, up to Rs 1,000; part of `total`), `private.apply_tip`, `quote_order`/`place_order` take `p_tip`, settlement posts the tip to the rider (`entry_type = tip`) and sends `rider.tip`, `rider_get_work`/`rider_earnings_summary`/rider payouts report tips                                                                     |
| `…27_store_deals.sql`             | `store_deals` (one per restaurant, 5–50 %, optional minimum and cap, end time; RLS: live deals public, own team and admins see all; writes via functions), `orders.deal_discount`, `private.apply_deal` + `private.priced_quote` (deal vs promo: bigger wins, never both), `merchant_save_deal` (owner/manager), `admin_set_deal_blocked` (notifies the team) |
| `…28_unanswered_orders.sql`       | `platform_settings.merchant_accept_minutes` (3–60, default 10), `orders.accept_reminded_at`, `private.answer_clock_start`, `handle_unanswered_orders` job (every minute: reminder after 3 min, system cancel after the limit), `admin_attention_orders`, fixed reasons translated in `notification_text_ur`                                                   |
| `…29_sold_out_today.sql`          | `products.available_again_at`, `private.next_opening` (first opening on a later day, or 06:00 local), `merchant_set_product_availability` (any team member, availability only), trigger clearing the return time when back on sale, `restock_sold_out_products` job (every 5 min)                                                                             |
| `…30_announcements.sql`           | `announcements` (audience, English and optional Urdu text, recipients; admins only), `admin_send_announcement` (active customers / riders / restaurant teams / everyone; Urdu text for Urdu readers; 5 per hour; audited)                                                                                                                                     |
| `…31_busy_kitchen.sql`            | `stores.busy_extra_minutes` / `busy_until`, `merchant_set_busy` (any team member; +10/20/30 min for 30/60/120 min, added to `prep_time_minutes`), guard against editing prep time while busy, `end_expired_busy_mode` job (every minute)                                                                                                                      |
| `…32_order_issues.sql`            | `order_issues` (one per order: kind, items with amounts, note, suggested refund, ticket, status; RLS: customer, restaurant team, admins), `report_order_issue` (customer, within 48 h of delivery; opens a high-priority ticket and tells the restaurant), `admin_resolve_order_issue` (note sent to the customer)                                            |
| `…33_sales_insights.sql`          | `merchant_sales_insights` (owners, managers, admins): top 5 dishes, delivered orders by local hour, average accept-to-ready minutes, rating and reported problems for a period                                                                                                                                                                                |

## Conventions

- **Primary keys:** `uuid` (`gen_random_uuid()`), except append-only logs, which use `bigint identity`.
- **Money:** `bigint` minor units with `check (>= 0)`. `orders` has a check that keeps `total` equal to its components.
  `order_items` checks `line_total`, and payouts check that `net_amount` equals its components.
- **Rates:** integer basis points (`1500` = 15%).
- **Timestamps:** `timestamptz`. `updated_at` is maintained by the `private.set_updated_at()` trigger.
- **Snapshots:** orders copy item names, prices, add-ons, address, tax rate and commission rate at checkout.
- **Soft delete:** products use `is_archived`. Order history uses `on delete set null` or `restrict`, so it is never lost.
- **Append-only:** `audit_logs` and `financial_ledger_entries` reject UPDATE and DELETE through a trigger.
- **Functions:** every `SECURITY DEFINER` function sets `search_path = ''` and fully qualifies names (a test enforces this).

## Spec-to-schema mapping (deviations from the requested list)

| Requested                                                                                                                                                                         | Implemented as                                   | Why                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `inventory`                                                                                                                                                                       | `products.stock_quantity` (nullable = untracked) | Restaurants rarely track stock; a separate table is premature                                |
| `product_addons`                                                                                                                                                                  | `product_addon_groups` + `product_addons`        | Needed for min/max selection rules ("choose 1 spice level")                                  |
| `commission_records`                                                                                                                                                              | as named, plus `store_commission_overrides`      | Commercial terms kept off the publicly readable `stores` table                               |
| (new) `rider_profiles`, `store_hours`, `store_category_links`, `verification_documents`, `order_delivery_codes`, `payment_events`, `platform_settings`, `support_ticket_messages` |                                                  | Approval workflow, opening hours, KYC, proof-of-delivery, webhook idempotency, configuration |

## Financial ledger

`financial_ledger_entries` is double-entry. Lines that share a `transaction_id` must sum to zero. They can only be written
through `private.post_ledger_transaction`, which client roles cannot execute. Sign convention: a positive amount is a credit
to the account (money owed to it). A cash order delivered for 1000, with 15% commission, posts:

| account             | amount |
| ------------------- | ------ |
| cash_clearing       | −1000  |
| merchant (store id) | +850   |
| platform            | +150   |

The balance per account is `sum(amount)`. Payouts post an offsetting transaction when marked paid.

## Indexes worth knowing

- `orders (customer_id, created_at desc)`, `orders (store_id, created_at desc)`, partial `orders (status)` for active orders
- `delivery_assignments`: partial unique index on `order_id` for live statuses (two riders can never hold one delivery),
  and on `rider_id` for active statuses (one delivery per rider)
- GIN trigram on `stores.name` and `products.name` for search

## Local verification without Docker

`pnpm db:test` boots PGlite (PostgreSQL 17 in WASM), loads `supabase/tests/supabase-shim.sql`, then applies every
migration and the seed. The shim provides roles, `auth.uid()`, `auth.users` and `storage.*`, and Supabase's permissive
default grants. Queries run as `authenticated` or `anon` with JWT claims set, exactly as PostgREST runs them.

**Limitation:** this proves the SQL is correct, but it is not a full Supabase stack. GoTrue, PostgREST, Storage and Realtime
are not exercised. Run `supabase db reset` against a local stack (needs Docker) or a staging project before release.

## Commands

```bash
pnpm db:test                                  # migrations + RLS + lifecycle tests (no Docker needed)
npx supabase start                            # local stack (needs Docker)
npx supabase db reset                         # re-apply migrations + seed locally
npx supabase link --project-ref <ref>         # link a hosted project
npx supabase db push                          # apply pending migrations to the linked project
npx supabase gen types typescript --linked > packages/types/src/database.gen.ts
```

## Rollback procedure

Migrations are forward-only. To roll back:

1. **Before deploying:** take a backup. On Pro plans and above, Supabase PITR covers this. Otherwise run `npx supabase db dump -f backup.sql --linked`.
2. **Schema-only mistakes:** write a new migration that reverts the change (for example `drop policy …; create policy …`) and `db push` it.
   Never edit a migration that has already been applied anywhere.
3. **Data-affecting mistakes:** restore with PITR to a timestamp before the deploy, or restore from the dump into a new project and repoint the apps.
4. Record the incident and the reverting migration in `docs/IMPLEMENTATION_PLAN.md`.

## Retention

| Data                              | Retention                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Orders, payments, ledger, payouts | Keep (financial records; check local statutory periods, often 5–10 years)                               |
| Rider location                    | Latest row only; delete the row when the rider goes offline (Phase 4)                                   |
| Audit logs                        | Keep at least 2 years                                                                                   |
| Verification documents            | Delete files 90 days after account closure unless legally required                                      |
| Notifications                     | Purge read notifications older than 90 days (scheduled job, Phase 7)                                    |
| Account deletion                  | Set `profiles.status = 'deleted'`, scrub PII (name, phone, addresses), keep financial rows linked by id |
