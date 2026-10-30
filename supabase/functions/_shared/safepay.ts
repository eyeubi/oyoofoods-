// Safepay (Pakistan) hosted checkout — pure helpers shared by the payment Edge Functions.
// Runtime-neutral (Web Crypto + fetch types only) so the same code runs in Deno and in Vitest.
//
// Flow, as implemented by Safepay's official Node SDK (@sfpy/node-sdk 3.x):
//   1. POST {api}/order/v1/init  { client: <public API key>, amount, currency, environment }
//      -> { data: { token: "track_..." } }   (the "tracker")
//   2. Redirect the customer to {checkout}/pay?beacon=<tracker>&order_id=..&redirect_url=..&cancel_url=..
//   3. On success Safepay returns to redirect_url with `tracker` and `sig`, where
//      sig = hex(HMAC-SHA256(key = v1 secret, message = tracker)).
//   4. Webhooks carry X-SFPY-SIGNATURE = hex(HMAC-SHA512(key = webhook secret, message = payload)).
//      The Node SDK signs JSON.stringify(body.data); the PHP SDK signs the raw body. Both are accepted.
// Amounts are sent in major units (e.g. 1234.50); this app stores minor units. Verify both against
// the Safepay sandbox before going live (see docs/API_INTEGRATIONS.md).

export type SafepayEnvironment = 'sandbox' | 'production';

export const SAFEPAY_HOSTS: Record<SafepayEnvironment, { api: string; checkout: string }> = {
  sandbox: {
    api: 'https://sandbox.api.getsafepay.com',
    checkout: 'https://sandbox.api.getsafepay.com/checkout/pay',
  },
  production: {
    api: 'https://api.getsafepay.com',
    checkout: 'https://getsafepay.com/checkout/pay',
  },
};

export const SAFEPAY_CURRENCIES = ['PKR', 'USD'] as const;

export function parseEnvironment(value: string | undefined): SafepayEnvironment {
  return value === 'production' ? 'production' : 'sandbox';
}

/** Minor units (12345) to Safepay's major-unit amount (123.45). PKR and USD both use 2 decimals. */
export function toSafepayAmount(minor: number): number {
  if (!Number.isSafeInteger(minor) || minor <= 0)
    throw new RangeError('Amount must be a positive integer');
  return minor / 100;
}

/** Safepay major-unit amount back to minor units, or null when absent/invalid. */
export function fromSafepayAmount(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export function buildInitRequest(opts: {
  environment: SafepayEnvironment;
  apiKey: string;
  amountMinor: number;
  currency: string;
}): { url: string; body: Record<string, unknown> } {
  if (!(SAFEPAY_CURRENCIES as readonly string[]).includes(opts.currency)) {
    throw new RangeError(`Safepay does not support ${opts.currency}`);
  }
  return {
    url: `${SAFEPAY_HOSTS[opts.environment].api}/order/v1/init`,
    body: {
      client: opts.apiKey,
      amount: toSafepayAmount(opts.amountMinor),
      currency: opts.currency,
      environment: opts.environment,
    },
  };
}

/** Extracts the tracker from an /order/v1/init response body. */
export function parseInitResponse(json: unknown): string | null {
  const token = (json as { data?: { token?: unknown } } | null)?.data?.token;
  return typeof token === 'string' && token.length >= 4 ? token : null;
}

export function buildCheckoutUrl(opts: {
  environment: SafepayEnvironment;
  tracker: string;
  orderId: string;
  redirectUrl: string;
  cancelUrl: string;
}): string {
  const params = new URLSearchParams({
    beacon: opts.tracker,
    cancel_url: opts.cancelUrl,
    env: opts.environment,
    order_id: opts.orderId,
    redirect_url: opts.redirectUrl,
    source: 'custom',
    webhooks: 'true',
  });
  return `${SAFEPAY_HOSTS[opts.environment].checkout}?${params.toString()}`;
}

const encoder = new TextEncoder();

export async function hmacHex(
  algorithm: 'SHA-256' | 'SHA-512',
  secret: string,
  message: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two hex strings (case-insensitive). */
export function timingSafeEqualHex(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function verifyRedirectSignature(
  tracker: string,
  signature: string,
  v1Secret: string,
): Promise<boolean> {
  if (!tracker || !signature || !v1Secret) return false;
  return timingSafeEqualHex(await hmacHex('SHA-256', v1Secret, tracker), signature);
}

export async function verifyWebhookSignature(
  rawBody: string,
  signature: string | null,
  webhookSecret: string,
): Promise<boolean> {
  if (!signature || !webhookSecret) return false;
  if (timingSafeEqualHex(await hmacHex('SHA-512', webhookSecret, rawBody), signature)) return true;
  try {
    const data = (JSON.parse(rawBody) as { data?: unknown }).data;
    if (data === undefined) return false;
    return timingSafeEqualHex(
      await hmacHex('SHA-512', webhookSecret, JSON.stringify(data)),
      signature,
    );
  } catch {
    return false;
  }
}

export interface WebhookInfo {
  eventId: string;
  type: string;
  outcome: 'succeeded' | 'failed' | 'ignored';
  tracker: string | null;
  amountMinor: number | null;
}

const SUCCESS_TYPES = [
  'payment.succeeded',
  'payment:created',
  'payment.created',
  'payment:succeeded',
];
const FAILURE_TYPES = ['payment.failed', 'payment:failed'];

/** Reads the fields we need from a verified webhook payload, tolerating v1 and v3 shapes. */
export async function interpretWebhook(rawBody: string): Promise<WebhookInfo> {
  const body = JSON.parse(rawBody) as Record<string, unknown>;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const notification = (data.notification ?? {}) as Record<string, unknown>;
  const str = (...values: unknown[]) =>
    values.find((v): v is string => typeof v === 'string' && v.length > 0) ?? null;
  const type = str(body.type, data.type, notification.type) ?? 'unknown';
  const tracker = str(data.tracker, notification.tracker, data.token, body.tracker);
  const eventId =
    str(body.id, data.id, body.token) ??
    `sha256:${(await hmacHex('SHA-256', 'oyoo-event-id', rawBody)).slice(0, 48)}`;
  return {
    eventId,
    type,
    outcome: SUCCESS_TYPES.includes(type)
      ? 'succeeded'
      : FAILURE_TYPES.includes(type)
        ? 'failed'
        : 'ignored',
    tracker,
    amountMinor: fromSafepayAmount(data.amount ?? notification.amount),
  };
}

/**
 * Only redirect back to the app's own deep links. `allowed` is a comma-separated list of
 * prefixes, e.g. "oyoo-customer://,exp://".
 */
export function isAllowedReturnUrl(url: unknown, allowed: string): url is string {
  if (typeof url !== 'string' || url.length > 500) return false;
  return allowed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .some((prefix) => url.startsWith(prefix));
}

/** Appends query parameters to a deep link that may already have some. */
export function withParams(url: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}
