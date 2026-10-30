// Starts a Safepay checkout for the signed-in customer's unpaid online order.
// POST { order_id, return_url } with the customer's Supabase JWT -> { checkout_url, expires_at }
// The amount always comes from the database, never from the request.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import {
  buildCheckoutUrl,
  buildInitRequest,
  isAllowedReturnUrl,
  parseInitResponse,
} from '../_shared/safepay.ts';
import { corsHeaders, json, log, paymentConfig, serviceClient } from '../_shared/server.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let config;
  try {
    config = paymentConfig();
  } catch (e) {
    log('payments_start.misconfigured', { message: (e as Error).message });
    return json({ error: 'Online payment is not available right now.' }, 503);
  }

  // Identify the caller from their own JWT (validated by Supabase Auth).
  const userClient = createClient(config.supabaseUrl, config.anonKey, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const { data: auth } = await userClient.auth.getUser();
  if (!auth.user) return json({ error: 'Please sign in again.' }, 401);

  let body: { order_id?: unknown; return_url?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  const orderId =
    typeof body.order_id === 'string' && UUID.test(body.order_id) ? body.order_id : null;
  if (!orderId) return json({ error: 'Invalid order' }, 400);
  if (!isAllowedReturnUrl(body.return_url, config.returnUrlPrefixes)) {
    return json({ error: 'Invalid return URL' }, 400);
  }

  const admin = serviceClient(config);
  const { data: prepared, error: prepError } = await admin.rpc('payment_prepare_checkout', {
    p_order_id: orderId,
    p_customer_id: auth.user.id,
  });
  if (prepError || !prepared) {
    return json({ error: prepError?.message ?? 'Order cannot be paid' }, 400);
  }
  const { payment_id, amount, currency, order_number, expires_at } = prepared as {
    payment_id: string;
    amount: number;
    currency: string;
    order_number: string;
    expires_at: string;
  };

  let init;
  try {
    init = buildInitRequest({
      environment: config.environment,
      apiKey: config.apiKey,
      amountMinor: Number(amount),
      currency,
    });
  } catch (e) {
    log('payments_start.unsupported', { message: (e as Error).message });
    return json({ error: 'This currency cannot be paid online.' }, 400);
  }
  const response = await fetch(init.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(init.body),
  }).catch(() => null);
  const tracker = response?.ok ? parseInitResponse(await response.json().catch(() => null)) : null;
  if (!tracker) {
    log('payments_start.provider_error', { status: response?.status ?? 'network', order_number });
    return json({ error: 'The payment provider is not responding. Please try again.' }, 502);
  }

  const { error: attachError } = await admin.rpc('payment_attach_tracker', {
    p_payment_id: payment_id,
    p_tracker: tracker,
  });
  if (attachError) return json({ error: attachError.message }, 409);

  const back = `${config.supabaseUrl}/functions/v1/payments-return`;
  const query = new URLSearchParams({ order: orderId, app: body.return_url as string });
  const checkoutUrl = buildCheckoutUrl({
    environment: config.environment,
    tracker,
    orderId: order_number,
    redirectUrl: `${back}?${query}`,
    cancelUrl: `${back}?${query}&cancelled=1`,
  });
  log('payments_start.ok', { order_number });
  return json({ checkout_url: checkoutUrl, expires_at });
});
