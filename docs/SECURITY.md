# Oyoo Foods — Security

## Trust boundaries

- **Untrusted:** everything from the mobile apps and the browser. That includes prices, totals, roles, order status, and
  `requested_role` in sign-up metadata.
- **Trusted:** PostgreSQL (RLS, constraints, `SECURITY DEFINER` RPCs), Supabase Auth JWT validation, and Edge Functions
  that hold secrets (Phase 6).

## Authorization model

| Mechanism                        | Purpose                                                                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user_roles`                     | Roles a user holds (`customer`, `rider`, `merchant`, `admin`). Clients can read their own rows but cannot write any.                                                 |
| Sign-up trigger                  | Grants only `customer`, `rider` or `merchant`. `admin` in metadata is ignored, and a test covers this.                                                               |
| `profiles.status`                | `suspended` or `deleted` makes `private.has_role()` false everywhere, so a suspended user loses role-based access immediately.                                       |
| `rider_profiles.approval_status` | Riders need `approved` before they can see any delivery (`private.is_approved_rider()`).                                                                             |
| `stores.status`                  | Unapproved stores and their menus are invisible to the public.                                                                                                       |
| `store_members`                  | Merchant access is per store (`owner`, `manager`, `staff`). Menu and settings writes need owner or manager.                                                          |
| RLS                              | Enabled on every public table. A test fails if any table lacks it.                                                                                                   |
| Privileges                       | `anon` has SELECT only. Client roles have no INSERT/UPDATE/DELETE on order, financial, role, audit or assignment tables. A test checks both table and column grants. |
| Column grants                    | Users can update only safe columns, such as `profiles.full_name`/`phone`/`avatar_url`, but never `status`.                                                           |
| RPCs                             | Privileged writes go through `SECURITY DEFINER` functions with `search_path = ''`. Each checks the caller.                                                           |
| Internal functions               | `private.apply_order_transition`, `private.post_ledger_transaction` and `private.write_audit` are revoked from client roles.                                         |

### Bootstrapping the first admin

Admins can't be created from any app. Run this once as the database owner (SQL editor or `psql`), using the user's id from Auth:

```sql
insert into public.user_roles (user_id, role) values ('<auth-user-uuid>', 'admin');
```

After that, admins grant or revoke roles with `admin_grant_role` and `admin_revoke_role`, which are audited.
An admin cannot suspend themselves or revoke their own admin role.

## Verified by tests (`supabase/tests/auth-rls.test.ts`, `order-lifecycle.test.ts`)

- A customer cannot read another customer's profile, addresses or orders.
- A merchant cannot read or modify another merchant's store, products, orders, commission records or ledger.
- An unassigned or unapproved rider cannot see orders. A rider sees only their own payouts.
- The proof-of-delivery code is visible only to the ordering customer.
- Two riders cannot hold the same delivery (unique index).
- No client role can insert or modify orders, financial rows or roles directly.
- Invalid status transitions are rejected by the RPC and again by the trigger. Merchants cannot mark orders picked up or delivered.
- Ledger transactions must balance and are append-only. Audit logs are append-only and admin-readable only.
- Private documents are readable only by their owner and admins. Store media can be written only by that store's members.
- Suspending a user removes access immediately and forces a rider offline.

## Secrets

- `.env*` files are git-ignored except `.env.example`, which holds placeholders only.
- Apps receive only `EXPO_PUBLIC_*` and `NEXT_PUBLIC_*` values: the Supabase URL and anon key, which are public by design.
  `assertNoPublicSecrets` throws if a variable with a public prefix looks like a secret (service_role, secret, private, webhook).
- The service-role key, payment secrets and webhook secrets belong only in Supabase Edge Function secrets
  (`supabase secrets set`) or the admin host's server-side env. They never go in the repository or a client bundle.
- Mobile sessions are stored in the Keychain or Keystore through `expo-secure-store` (chunked), not plain AsyncStorage.

## Authentication settings (`supabase/config.toml`; mirror these in the hosted project dashboard)

- Email confirmation required. Minimum password length 8 with letters and digits. Secure password change on.
- Refresh token rotation on. JWT expiry 1 hour.
- Redirect allow-list limited to the app schemes (`oyoo-customer://`, `oyoo-rider://`, `oyoo-merchant://`) and the admin origin.
- Password-reset responses don't reveal whether an email is registered.

## File uploads

| Bucket         | Public | Max size | MIME            | Write access                                                  |
| -------------- | ------ | -------- | --------------- | ------------------------------------------------------------- |
| `public-media` | yes    | 5 MB     | jpeg, png, webp | owners/managers of `stores/{store_id}/…`                      |
| `avatars`      | yes    | 2 MB     | jpeg, png, webp | user's own `{user_id}/…`                                      |
| `documents`    | **no** | 10 MB    | jpeg, png, pdf  | user's own `{user_id}/…`; no overwrite or delete; admins read |

## Logging

Never log passwords, tokens, OTP codes, card data or full addresses. `audit_logs.details` stores changed configuration
values and reasons, not credentials. Card numbers and CVV are never stored: online payments will use the provider's hosted fields or SDK.

## Known limitations / required production reviews

1. **Rate limiting.** Supabase Auth limits sign-in, sign-up and OTP (review the limits in the production project's Auth
   settings). Application limits live in the database (migration 016, `private.check_rate_limit`): checkout, quotes and
   promo attempts, delivery codes (5 per order and 15 per rider per hour), support tickets and messages, addresses,
   documents, device tokens and error reports. Anonymous callers are keyed by the `x-forwarded-for` client IP. For
   volumetric abuse, add Cloudflare or Supabase's network restrictions in front of the API.
2. **Phone OTP** isn't configured yet (SMS provider pending launch-country decision).
3. **MFA for admins.** Built (Phase 8): admins set up TOTP under admin → Security. Turning on "require for all admins"
   (`platform_settings.admin_mfa_required`) makes `private.is_admin()` require a JWT with `aal = aal2`, so password-only
   sessions lose admin access in the database as well as in the dashboard. It can only be switched on from an MFA-verified
   session. Switch it on before production.
4. **Storage MIME checks** rely on the declared content type. Add server-side content sniffing for documents (Edge Function) before launch.
5. **Testing gap.** RLS tests run on PGlite with a Supabase shim. Repeat them against a staging Supabase project before launch.
6. **Penetration test** of the RPC surface before the public launch.
7. **Legal review.** A privacy policy and data-processing terms are required for location and KYC data.

## Account deletion

People delete their own account from Account → Delete account in each app (`delete_my_account`). Personal data is
removed or anonymized and sign-in is blocked; orders, payments and ledger entries are kept without name, phone or street
address because they are financial records. KYC files in the private `documents` bucket must still be removed through the
Storage API (SQL cannot delete storage objects). They are queued automatically; clear the queue in admin → Security →
Privacy cleanup.
