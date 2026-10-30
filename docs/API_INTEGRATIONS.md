# Oyoo Foods — External Integrations

Status as of Phase 6. Nothing in the codebase simulates a successful payment, push delivery or geocode.

| Integration                            | Status                                                                                         | Needed from you                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Supabase (Auth, DB, Storage, Realtime) | Live dev project `jidvzjxibmksttrictbt`; migrations 001–015 applied                            | Pro plan before launch                                   |
| Email (verification, reset)            | Supabase built-in sender (dev only, heavily rate-limited)                                      | SMTP provider (Resend, Postmark, SES…)                   |
| SMS OTP                                | Not configured                                                                                 | Provider account                                         |
| Maps / geocoding                       | Built: provider abstraction; device geocoder (no key) in use; Google used when a key is set    | Optional: Google Maps key (restricted) for map views     |
| Push notifications                     | Built and verified on the hosted DB up to Expo's API; apps register when an EAS project exists | Expo account (`eas init`), FCM for Android, APNs for iOS |
| Payments                               | Built for Safepay (hosted checkout, signed redirect + webhook); **not yet run in sandbox**     | Safepay sandbox keys, `supabase login` to deploy         |
| Error monitoring                       | Not started (Phase 7)                                                                          | Sentry (or similar) DSN                                  |

## Supabase

- Clients use the **anon key** plus the user's JWT, so all access passes through RLS.
- The **service-role key** is used only inside Edge Functions (Supabase injects it; it is never in this repo or the apps).
- Free tier: projects pause after a week of inactivity and have no backups. Use **Pro (~US$25/month per project) for production**,
  which includes daily backups. PITR is an add-on.

## Maps and geocoding

`apps/customer/src/lib/geocoding.ts` defines one `Geocoder` interface (`search(text)`, `reverse(point)`):

| Condition                                | Provider                                    | Notes                                                    |
| ---------------------------------------- | ------------------------------------------- | -------------------------------------------------------- |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is set | Google Geocoding API                        | Restrict the key to the app bundle IDs and Geocoding API |
| No key, Android/iOS                      | Phone's built-in geocoder (`expo-location`) | Free; coverage of house numbers varies                   |
| No key, web                              | None — customers pin their GPS location     | Web is a preview target only                             |

- Address entry: "Use my current location" pins GPS and pre-fills street/area/city by reverse geocoding. "Not there now? Find
  this address" geocodes the typed address; the app labels that pin as approximate.
- Distances for fees and dispatch are straight-line (`haversine_meters`); a routing API can replace them later.
- Riders get turn-by-turn directions through a Google Maps URL (`https://www.google.com/maps/dir/?api=1…`), which needs no
  key and opens the installed maps app.
- Customers see the rider's first name, vehicle, distance and "updated N s ago" (`customer_delivery_status`, polled every
  15 s) with "Track on map" opening the maps app. An in-app map view (`react-native-maps`) needs a Google key restricted by
  Android package + SHA-1 and iOS bundle ID; it is not added yet.

## Push notifications (Expo)

How it works:

1. Each app calls `usePushNotifications({ app })` (`packages/ui/src/push`). After sign-in it asks permission, gets an Expo
   push token and stores it with `register_device_token` (an upsert that moves a token to whoever signs in). Sign-out deletes
   the token first, so the next person using the phone does not receive the previous user's alerts.
2. Every row inserted into `notifications` (order updates, new orders, delivery offers, refunds, support replies) is queued in
   `push_outbox` for the user's devices **of the matching app** (`private.notification_app`: `delivery.*`/`rider.*` → rider,
   `order.new` → merchant, everything else → customer).
3. The queue is sent immediately with `pg_net` to `https://exp.host/--/api/v2/push/send` (asynchronous, after commit).
4. `private.process_push_results()` runs every 30 s (pg_cron): marks messages sent/failed, retries transport errors up to
   3 times, deletes tokens Expo reports as `DeviceNotRegistered`, and drops outbox rows after 7 days.
5. Tapping a notification opens the order (customer, merchant) or the Deliveries tab (rider).

Verified on the hosted project (2026-10-30): a notification for the test rider produced an HTTP call to Expo, Expo's
`DeviceNotRegistered` reply was read back, the message was marked failed and the token was removed.

Still needed from you to receive real pushes on phones:

- An Expo account and `npx eas init` in each app (adds `extra.eas.projectId` to `app.json`). Without it the apps skip
  registration and log a warning.
- Android: Firebase project + FCM v1 service-account key uploaded with `eas credentials`. Push does not work in Expo Go on
  Android (SDK 53+); use a development build (`eas build --profile development`).
- iOS: Apple Developer account; EAS creates the APNs key.
- Optional: enable "enhanced push security" in Expo and store the access token as a database secret (not needed now).

## Payments (Safepay)

Chosen provider: **Safepay** (Pakistan; cards, Raast/bank and wallets). The integration follows Safepay's official Node SDK
(`@sfpy/node-sdk` 3.x), whose source defines the endpoints and signatures used here.

```
Customer app                Edge Functions (service role)                 Safepay
-----------                 -----------------------------                 -------
place_order(online) ─► order pending_payment, payment pending
"Pay" ─────────────────► payments-start ── POST /order/v1/init ───────────► tracker
                         (amount from DB)   attach tracker to payment
in-app browser ◄──────── checkout URL (…/checkout/pay?beacon=tracker…)
                                                          customer pays ──►
                         payments-return ◄── redirect (tracker, sig) ─────── HMAC-SHA256(tracker, v1 secret)
                           verify sig → payment_confirm(stored amount)
app deep link ◄───────── 303 oyoo-customer://payment-result?status=paid
                         payments-webhook ◄── POST + X-SFPY-SIGNATURE ────── HMAC-SHA512(payload, webhook secret)
                           verify → payment_events (dedupe) → payment_confirm(reported amount)
```

Guarantees (database tests in `supabase/tests/integrations.test.ts`, helper tests in `supabase/tests/safepay.test.ts`):

- Amounts come only from the database. A webhook amount that differs from the stored amount is rejected (`amount_mismatch`).
- Only the service role can change payment state (`payment_*` RPCs); customers, merchants and admins get "permission denied".
- Redirect and webhook are independent; whichever arrives first confirms the payment, the other is a no-op.
- Redeliveries are stored once (`payment_events` unique key) and acknowledged with 200.
- Unpaid orders expire after `payment_timeout_minutes` (default 30): `payment_failed`, stock and promo usage released.
  A payment that arrives after expiry queues a full refund automatically.
- The restaurant is alerted only after payment. A paid order that is rejected or cancelled queues a full refund.
- Return URLs are restricted to the app's deep links (`PAYMENT_RETURN_URL_PREFIXES`), so the endpoint is not an open redirect.

To verify in the Safepay sandbox before enabling (these points are not documented precisely by Safepay):

1. The `amount` unit for `/order/v1/init` (implemented as major units, e.g. `1234.50`) — check the amount shown on the
   sandbox checkout page.
2. The webhook event names and fields (implemented: `payment.succeeded`/`payment:created` = paid, `payment.failed` = failed;
   tracker read from `data.tracker` or `data.notification.tracker`). Every verified webhook is stored in `payment_events` with
   its full payload, so the first sandbox payment shows the real shape.
3. Whether the redirect arrives as GET query parameters or a POST form (both are handled).

### Refunds

Safepay's v1 API has no documented refund endpoint, so refunds are paid back from the **Safepay merchant dashboard** (or in
cash for cash orders) and recorded in admin → Finance → Refunds with the provider's reference. Completing a refund on a
delivered order posts balancing ledger entries charged to Oyoo Foods or to the restaurant (deducted from its next payout),
updates the payment status (`refunded` / `partially_refunded`) and notifies the customer. Payouts stay manual
(`merchant_payouts`/`rider_payouts` marked paid with a bank reference).

### Setup (you)

1. Create a Safepay sandbox merchant account (sign up at getsafepay.com). From **Developers**: the API key
   (`sec_…`), the v1 secret, and add an endpoint
   `https://jidvzjxibmksttrictbt.supabase.co/functions/v1/payments-webhook` to get the webhook secret.
2. Log in the Supabase CLI once: `npx supabase login` (opens the browser).
3. Set the secrets (they never enter Git or the apps):

   ```sh
   npx supabase secrets set --project-ref jidvzjxibmksttrictbt \
     SAFEPAY_ENVIRONMENT=sandbox SAFEPAY_API_KEY=sec_... SAFEPAY_V1_SECRET=... SAFEPAY_WEBHOOK_SECRET=... \
     PAYMENT_RETURN_URL_PREFIXES="oyoo-customer://,exp://"
   ```

   Remove `exp://` (Expo Go) for production builds.

4. Deploy: `npx supabase functions deploy payments-start payments-return payments-webhook --project-ref jidvzjxibmksttrictbt`
   (JWT settings come from `supabase/config.toml`).
5. Admin → Settings → tick **Online payments (Safepay)**. Safepay supports PKR and USD; production should use PKR.
