// Safepay sends the customer here after checkout (redirect_url / cancel_url). The signed tracker
// is verified, the payment is confirmed for the amount stored with that tracker, and the customer
// is sent back to the app. The webhook confirms the same payment independently; whichever arrives
// first wins and the other is a no-op.
import { isAllowedReturnUrl, verifyRedirectSignature, withParams } from '../_shared/safepay.ts';
import { log, paymentConfig, redirect, serviceClient } from '../_shared/server.ts';

async function readParams(req: Request): Promise<URLSearchParams> {
  const params = new URLSearchParams(new URL(req.url).search);
  if (req.method === 'POST') {
    const type = req.headers.get('Content-Type') ?? '';
    const text = await req.text().catch(() => '');
    if (type.includes('application/json')) {
      try {
        for (const [k, v] of Object.entries(JSON.parse(text) as Record<string, unknown>)) {
          if (typeof v === 'string') params.set(k, v);
        }
      } catch {
        // ignore malformed bodies; the signature check below fails closed
      }
    } else {
      for (const [k, v] of new URLSearchParams(text)) params.set(k, v);
    }
  }
  return params;
}

function page(message: string): Response {
  return new Response(
    `<!doctype html><meta name="viewport" content="width=device-width"><title>Oyoo Foods</title>` +
      `<body style="font-family:system-ui;padding:24px"><p>${message}</p><p>You can return to the Oyoo Foods app.</p></body>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

Deno.serve(async (req) => {
  const config = (() => {
    try {
      return paymentConfig();
    } catch {
      return null;
    }
  })();
  if (!config) return page('Payments are temporarily unavailable.');

  const params = await readParams(req);
  const app = params.get('app');
  const orderId = params.get('order') ?? '';
  if (!isAllowedReturnUrl(app, config.returnUrlPrefixes)) return page('Payment finished.');
  const back = (status: string) => redirect(withParams(app, { status, order: orderId }));

  if (params.get('cancelled') === '1') return back('cancelled');

  const tracker = params.get('tracker') ?? '';
  const sig = params.get('sig') ?? '';
  if (!(await verifyRedirectSignature(tracker, sig, config.v1Secret))) {
    log('payments_return.unverified', { has_tracker: Boolean(tracker) });
    // Not proof of payment; the webhook may still confirm it.
    return back('pending');
  }

  const admin = serviceClient(config);
  const { data: payment } = await admin
    .from('payments')
    .select('amount, order_id')
    .eq('provider', 'safepay')
    .eq('provider_payment_id', tracker)
    .maybeSingle();
  if (!payment || payment.order_id !== orderId) {
    log('payments_return.unknown_tracker', {});
    return back('pending');
  }
  await admin.rpc('payment_record_event', {
    p_provider: 'safepay',
    p_event_id: `redirect:${tracker}`,
    p_event_type: 'redirect.verified',
    p_payload: { tracker, order_id: orderId },
  });
  const { data: result, error } = await admin.rpc('payment_confirm', {
    p_provider: 'safepay',
    p_tracker: tracker,
    p_amount: payment.amount,
    p_event_id: `redirect:${tracker}`,
  });
  if (error) {
    log('payments_return.confirm_failed', { message: error.message });
    return back('pending');
  }
  log('payments_return.ok', { result });
  return back(
    result === 'confirmed' || result === 'already_confirmed'
      ? 'paid'
      : result === 'refund_queued'
        ? 'refund'
        : 'pending',
  );
});
