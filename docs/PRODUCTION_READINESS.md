# Oyoo Foods — Production Readiness

Status on 2026-10-30, at the end of Phase 7. ✅ done and verified · 🟡 built, needs your account or a device to finish ·
⬜ open.

## Verified in this repository

| Area                | Status | Evidence                                                                                                                                                                          |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database tests      | ✅     | 151 database tests (RLS, state machine, checkout, merchant, rider, admin, payments, hardening) + 6 payment-signature tests on every `pnpm check`                                  |
| Unit tests          | ✅     | Domain pricing/state machine, validation, Safepay signatures, theme contrast                                                                                                      |
| Type safety / lint  | ✅     | 32 Turborepo tasks green; Edge Functions type-checked with Deno (`pnpm --filter @oyoo/db functions:check`)                                                                        |
| Admin E2E           | ✅     | Playwright: 18 tests against the hosted dev project (access control, every page, order detail, sign-out)                                                                          |
| Mobile E2E          | 🟡     | Maestro flows written (`apps/*/.maestro`); need a device or emulator with a development build to run                                                                              |
| Builds              | ✅     | Admin `next build`; customer/rider/merchant Android bundles export                                                                                                                |
| Security advisor    | ✅     | Supabase security advisor: no issues                                                                                                                                              |
| Performance advisor | ✅     | No issues after splitting overlapping RLS policies (migration 017)                                                                                                                |
| Schema drift        | ✅     | Hosted `schema_migrations` = the 17 migration files in the repo; ledger sums to zero                                                                                              |
| Rate limiting       | ✅     | Checkout (5/10 min), quotes (120/10 min), promo attempts (20/10 min), delivery codes (5/order, 15/h/rider), tickets, messages, addresses, documents, device tokens, error reports |
| Error monitoring    | ✅     | Apps and admin report crashes to `client_errors`; admin → Errors groups them; 30-day retention                                                                                    |
| Audit trail         | ✅     | Admin actions and configuration changes in `audit_logs` (append-only), viewer in admin                                                                                            |
| Secrets             | ✅     | No secrets in Git (checked before each commit); service-role key only inside Edge Functions                                                                                       |

## Needs your accounts before launch

| Item                          | Why                                                                                                     | Where documented         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------ |
| Safepay sandbox → live keys   | Online payments; verify amount units and webhook format in sandbox first                                | docs/API_INTEGRATIONS.md |
| `supabase login`              | Deploy the payment Edge Functions and set secrets                                                       | docs/DEPLOYMENT.md       |
| Expo account + `eas init`     | Push tokens, development and store builds                                                               | docs/API_INTEGRATIONS.md |
| Firebase (FCM) / Apple (APNs) | Push delivery on Android / iOS                                                                          | docs/API_INTEGRATIONS.md |
| Google Play / Apple Developer | Store listings (US$25 one-time / US$99 per year)                                                        | docs/DEPLOYMENT.md       |
| Custom SMTP                   | Supabase's built-in email sender is rate-limited to a few emails/hour                                   | docs/SECURITY.md         |
| Supabase Pro (prod project)   | Daily backups (7 days), no auto-pause; PITR optional                                                    | docs/DEPLOYMENT.md       |
| Sentry (optional)             | Native crash symbolication; in-house error reports already work                                         | below                    |
| Google Maps key (optional)    | In-app map view; geocoding already works with the phone's geocoder                                      | docs/API_INTEGRATIONS.md |
| Privacy policy and terms      | Required by both stores; publish the pages, then enter the URLs in admin → Settings (shown in all apps) | —                        |

## Production checklist

- [ ] Separate production Supabase project on Pro; apply migrations with `supabase db push`; **do not** run `seed.sql`
      or the demo catalog
- [ ] Rotate every credential shared during development (database password, admin and test-account passwords)
- [ ] Auth: email confirmation on, custom SMTP, redirect URLs restricted to the app schemes and admin origin
- [ ] Admin MFA: each admin sets up an authenticator (admin → Security), then switch on "Require for all admins"
- [ ] First admin bootstrapped as in docs/SECURITY.md; remove test accounts from production
- [ ] `platform_settings`: currency (PKR), tax, service fee, commission, rider pay, timeouts
- [ ] Delivery areas with real centres and fees; store categories
- [ ] Payment: Safepay production keys as function secrets; `PAYMENT_RETURN_URL_PREFIXES=oyoo-customer://` (no `exp://`);
      one real low-value payment and refund end to end before enabling for customers
- [ ] Push: FCM and APNs credentials in EAS; test a push to each app on a real device
- [ ] Final bundle IDs (`com.oyoofoods.*` are placeholders) and store listings with privacy policy URL
- [ ] `pnpm check` green; admin E2E green against staging; Maestro flows green on one Android and one iOS device
- [ ] Backups: confirm daily backups in the dashboard; run the restore drill below once before launch
- [ ] Monitoring: watch admin → Errors and Supabase logs daily during the first weeks

## Backup and restore drill

Done here (2026-10-30): verified that the hosted project's applied migrations exactly match the repository, so the
schema can be rebuilt from Git at any time (every test run rebuilds it from scratch), and that the financial ledger
balances.

Not possible on this machine: a full data dump, because `supabase db dump` needs Docker (or `pg_dump`), which is not
installed. To complete the drill on a machine with Docker:

```sh
npx supabase db dump --db-url "$DB_URL" -f backup-schema.sql
npx supabase db dump --db-url "$DB_URL" --data-only -f backup-data.sql
# restore into a scratch project, then:
pnpm db:test                         # schema behaves
# compare row counts of orders, payments, financial_ledger_entries; ledger sum must be 0
```

On Supabase Pro, daily backups can also be restored from the dashboard (Database → Backups) into the same or a new
project. Record how long the restore took.

## Error monitoring

Crashes (render errors and uncaught JavaScript errors) in all three apps and errors in the admin dashboard are sent to
`report_client_error` and appear in admin → **Errors**, grouped by message and stack location, with counts, affected
users, platform and app version. Reports are capped in size, rate-limited (30/hour per user or IP) and kept 30 days.
Do not put personal data in error messages.

Sentry can be added later for native crashes (Java/Objective-C) and source-mapped stacks: install
`@sentry/react-native` and `@sentry/nextjs`, and set the DSN as an environment variable. The in-house reporting can stay
as a fallback.
