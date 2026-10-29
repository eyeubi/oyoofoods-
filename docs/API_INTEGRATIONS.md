# Oyoo Foods — External Integrations

Status as of Phase 1. No integration below is connected yet. Nothing in the codebase simulates a successful payment, push
delivery or geocode.

| Integration                            | Status                                                          | Needed from you                        |
| -------------------------------------- | --------------------------------------------------------------- | -------------------------------------- |
| Supabase (Auth, DB, Storage, Realtime) | Schema ready and tested on PGlite; **no hosted project linked** | Project URL, anon key, DB password     |
| Email (verification, reset)            | Supabase built-in sender (dev only, heavily rate-limited)       | SMTP provider (Resend, Postmark, SES…) |
| SMS OTP                                | Not configured                                                  | Provider account + launch country      |
| Maps / geocoding                       | Not started (Phase 6)                                           | Provider choice + restricted API keys  |
| Push notifications                     | Tables and RPC ready (`device_tokens`, `register_device_token`) | Expo account, FCM, APNs key            |
| Payments                               | Tables ready (`payments`, `payment_events`, `refunds`)          | Gateway for launch country             |
| Error monitoring                       | Not started (Phase 7)                                           | Sentry (or similar) DSN                |

## Supabase

- Clients use the **anon key** plus the user's JWT, so all access passes through RLS.
- The **service-role key** is used only server-side (Edge Functions, and admin server code if ever needed). It bypasses RLS.
- Free tier: projects pause after a week of inactivity and have no backups. Use **Pro (~US$25/month per project) for production**,
  which includes daily backups. PITR is an add-on.

## Maps (Phase 6 plan)

- Abstraction: `geocode(address)`, `reverseGeocode(lat, lng)`, `placesAutocomplete(text)`, `routeDistance(a, b)`.
  Calls go through an Edge Function so the server key stays secret and responses can be cached.
- Client map rendering uses `react-native-maps` with a platform key restricted by Android package and SHA-1, and by iOS bundle ID.
- Distance for fees: Phase 2 uses straight-line `haversine_meters` (documented as approximate). A routing API can replace it later.
- **Dev fallback:** with no key, address entry is manual and coordinates come from the device GPS only. The UI labels these
  coordinates as unverified and never shows fabricated positions as live.
- Pricing (Google Maps Platform): Places Autocomplete, Geocoding and Routes are billed per request after a monthly free
  allowance. Check current rates at https://mapsplatform.google.com/pricing and set budget alerts and quotas per API.

## Push notifications (Phase 6 plan)

- Expo push service (free) through `expo-notifications`. Tokens are stored with `register_device_token` (an upsert, which
  handles devices that switch accounts).
- Notifications are sent from database events by an Edge Function using an Expo access token, never from clients.
- `DeviceNotRegistered` receipts delete the token. Every notification is also written to `notifications` (in-app inbox).

## Payments (Phase 6 plan)

Provider interface (implemented server-side in Edge Functions):

```ts
interface PaymentProvider {
  createPayment(order: {
    id;
    amount;
    currency;
    customer;
  }): Promise<{ providerPaymentId; clientSecretOrRedirectUrl }>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<VerifiedEvent>; // throws on bad signature
  refund(providerPaymentId: string, amount: number): Promise<{ providerRefundId; status }>;
}
```

- `cash` provider: the payment is recorded as `pending` and becomes `succeeded` when the rider confirms cash collection.
- Webhooks: verify the signature against the raw body, then insert into `payment_events (provider, event_id)`. A duplicate
  key means the event was already processed, so return 200. Payment and order transitions happen in the same transaction.
- **Do not assume a provider works in the launch country.** Stripe, Adyen, Checkout.com, PayFast, JazzCash/Easypaisa,
  Paystack, Razorpay and others differ by country and by marketplace-payout support. Payouts stay manual
  (`merchant_payouts`/`rider_payouts` marked paid with an external reference) until a provider with verified payout
  support is configured.
