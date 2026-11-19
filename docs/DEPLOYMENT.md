# Oyoo Foods — Development & Deployment

## Prerequisites

| Tool                | Version                | Notes                                                           |
| ------------------- | ---------------------- | --------------------------------------------------------------- |
| Node.js             | ≥ 20 (developed on 24) |                                                                 |
| pnpm                | 9.15.x                 | `npm i -g pnpm@9` (or `corepack enable pnpm` with admin rights) |
| Docker Desktop      | optional               | Only for the local Supabase stack (`npx supabase start`)        |
| Expo Go / dev build |                        | To run mobile apps on a device                                  |
| EAS CLI             | latest                 | `npx eas-cli@latest` for cloud builds                           |

## Local development

```bash
pnpm install
pnpm check                 # typecheck + lint + all tests (no Docker or credentials needed)
pnpm db:test               # database migrations, RLS and order lifecycle only
pnpm brand:assets          # regenerate icons and splash images from assets/brand/oyoo-mark.svg
```

### Backend options

**A. Local Supabase stack (needs Docker):**

```bash
npx supabase start         # prints API URL and anon key
npx supabase db reset      # applies migrations + seed.sql
```

**B. Hosted development project:**

```bash
npx supabase login
npx supabase link --project-ref <dev-project-ref>
npx supabase db push                      # apply migrations
psql "<connection-string>" -f supabase/seed.sql   # dev/staging ONLY: demo users and stores
```

Then copy the dashboard's Auth settings from `supabase/config.toml`: email confirmations, password policy and redirect URLs.

### App environment

```bash
cp apps/customer/.env.example apps/customer/.env     # and rider, merchant
cp apps/admin/.env.example apps/admin/.env.local
# fill EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY and NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY
```

### Run

```bash
pnpm dev:customer          # Expo dev server; press a (Android) / i (iOS) or scan with Expo Go
pnpm dev:rider
pnpm dev:merchant
pnpm dev:admin             # http://localhost:3000
```

Demo accounts (seed only; password `OyooDev123!`): `admin@`, `customer@`, `merchant@`, `merchant2@`, `rider@` (approved),
`rider2@` (pending) `oyoo.test`.

## Environments

|             | Supabase project          | Apps                                              | Notes                               |
| ----------- | ------------------------- | ------------------------------------------------- | ----------------------------------- |
| development | local stack or `oyoo-dev` | `.env` files                                      | seed data allowed                   |
| staging     | `oyoo-staging`            | EAS `preview` profile, admin preview deploy       | seed data allowed; RLS re-test here |
| production  | `oyoo-prod`               | EAS `production` profile, admin production deploy | **never seed; never run tests**     |

Use separate Supabase projects (not branches of one project) so keys and data never mix. EAS environment variables
(`eas env:create --environment production`) hold each environment's `EXPO_PUBLIC_*` values.

## Database deploy

```bash
npx supabase link --project-ref <ref>
npx supabase db dump -f backups/pre-deploy-$(date +%F).sql --linked   # backup first
npx supabase db push
pnpm db:test                                                           # must pass before pushing
```

## Edge Functions (payments)

```bash
npx supabase login                                   # once
pnpm --filter @oyoo/db functions:check               # Deno type-check
npx supabase secrets set --project-ref <ref> SAFEPAY_ENVIRONMENT=sandbox SAFEPAY_API_KEY=... \
  SAFEPAY_V1_SECRET=... SAFEPAY_WEBHOOK_SECRET=... PAYMENT_RETURN_URL_PREFIXES="oyoo-customer://"
npx supabase functions deploy payments-start payments-return payments-webhook --project-ref <ref>
```

JWT verification per function is set in `supabase/config.toml` (`payments-return` and `payments-webhook` are called by
Safepay and verify its HMAC signatures instead). See docs/API_INTEGRATIONS.md for the full payment setup.

## Admin dashboard (Next.js)

- Build: `pnpm --filter @oyoo/admin build`. The output is a standard Node server (`next start`).
- Host: Vercel (set the root directory to `apps/admin`; pnpm workspaces are detected automatically) or any Node host or container.
- Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_ENV`.
- Add the admin origin (e.g. `https://admin.oyoofoods.com`) to Supabase Auth → URL configuration.
- HTTPS: automatic on Vercel. Elsewhere, terminate TLS at the proxy. HSTS is sent by `next.config.ts`.

## Android / iOS (EAS)

```bash
cd apps/customer            # repeat for rider and merchant
npx eas-cli@latest init     # creates the EAS project and writes its projectId
npx eas-cli@latest build --profile preview --platform android    # internal APK
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production --platform all
```

- Bundle IDs: `com.oyoofoods.customer`, `.rider`, `.merchant` (placeholders: confirm before the first store submission).
- Required accounts: **Apple Developer Program (US$99/year)** and **Google Play Console (US$25 one-time)**. EAS free tier
  has limited build minutes; paid plans start around US$19/month.
- Rider background location (Phase 10) runs only during an active delivery. Store review needs a justification, e.g.
  "Riders share their location in the background only while delivering an order, so the customer can track it. A
  persistent notification is shown and tracking stops when the delivery is completed." Google Play also requires a
  short video of the feature and the in-app disclosure; test on real Android and iOS devices first.

## Recurring costs (estimates, verify current pricing)

| Service                     | Cost                                                                  |
| --------------------------- | --------------------------------------------------------------------- |
| Supabase Pro (prod)         | ~US$25/month + usage; staging can stay on the free tier               |
| Vercel (admin)              | Free (Hobby) for evaluation; Pro ~US$20/user/month for commercial use |
| Apple Developer             | US$99/year                                                            |
| Google Play                 | US$25 once                                                            |
| SMTP (e.g. Resend/Postmark) | free tier → ~US$15–20/month                                           |
| SMS OTP                     | per message, varies strongly by country                               |
| Maps                        | per request after free allowance                                      |
| Payment gateway             | per transaction (typically 2–4% + fixed fee)                          |

## Production checklist

- [ ] Separate prod Supabase project on a paid plan; backups or PITR enabled
- [ ] Auth: email confirmation on, custom SMTP, redirect URLs restricted, MFA for admins
- [ ] `platform_settings` reviewed (currency, tax, commission, fees, COD/online toggles)
- [ ] First admin bootstrapped (docs/SECURITY.md); demo seed **not** applied
- [ ] Service areas configured with real fee rules
- [ ] Maps keys restricted per platform; billing alerts set
- [ ] Payment gateway verified for the launch country; webhook secret stored as a function secret
- [ ] Push credentials (FCM, APNs) uploaded to EAS
- [ ] Error monitoring DSN configured
- [ ] `pnpm check` and RLS tests pass against staging
- [ ] Privacy policy and terms URLs added to store listings

## Backup and recovery

- Supabase Pro takes daily backups, kept 7 days. Enable PITR for finer recovery.
- Before every migration: `npx supabase db dump --linked -f …`. Also take a scheduled weekly logical dump, stored off-platform.
- **Restore drill (quarterly):** restore the latest dump into a scratch project, run `pnpm db:test` against it, and record the duration.
- Storage objects are not part of DB dumps. Mirror the `documents` bucket with the S3-compatible API if retention is required.

## Rollback

- **Database:** see docs/DATABASE.md → "Rollback procedure".
- **Admin:** redeploy the previous build (Vercel → Deployments → Promote).
- **Mobile:** JS-only regressions can be fixed with `eas update --branch production` to a previous update. Native regressions
  need a new store build. Keep the previous build available for staged rollout halts.

## App smoke tests

`packages/e2e` holds Playwright smoke tests for the web builds of the customer, restaurant and rider apps. They
sign in with demo accounts and only open screens. Set `E2E_CUSTOMER_EMAIL`/`E2E_CUSTOMER_PASSWORD`,
`E2E_MERCHANT_EMAIL`/`E2E_MERCHANT_PASSWORD` (a restaurant owner) and `E2E_RIDER_EMAIL`/`E2E_RIDER_PASSWORD` (an
approved rider), then run `pnpm --filter @oyoo/e2e e2e`. On Windows, start the Expo servers from an upper-case
`C:\` path.

## Client demo on this PC

`scripts/demo/start-demo.bat` starts the customer (8081), restaurant (8082) and rider (8083) web apps and the admin
dashboard (3000), waits until they answer and opens the three apps in phone-sized Chrome windows (own Chrome profile
in `%LOCALAPPDATA%\OyooDemoChrome`) and the dashboard in a normal window. `scripts/demo/stop-demo.bat` stops whatever
listens on those ports. Desktop shortcuts "Oyoo Demo - Start" / "Oyoo Demo - Stop" point to them. The apps use the
hosted dev project, so the PC needs internet. Expo starts with `--clear` so a reinstalled `node_modules` never leaves
Metro's cache pointing at old folders. Demo logins are kept outside the repo.
