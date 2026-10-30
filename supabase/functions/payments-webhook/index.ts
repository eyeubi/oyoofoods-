// Safepay webhook endpoint. Verifies X-SFPY-SIGNATURE over the raw body, stores the event once
// (redeliveries are acknowledged without reprocessing) and confirms or records the payment.
// Returns 200 for anything handled so Safepay stops retrying; 401 for bad signatures; 500 on
// transient errors so Safepay retries.
import { interpretWebhook, verifyWebhookSignature } from '../_shared/safepay.ts';
import { json, log, paymentConfig, serviceClient } from '../_shared/server.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let config;
  try {
    config = paymentConfig();
  } catch {
    return json({ error: 'Not configured' }, 503);
  }

  const raw = await req.text();
  if (
    !(await verifyWebhookSignature(raw, req.headers.get('X-SFPY-SIGNATURE'), config.webhookSecret))
  ) {
    log('payments_webhook.bad_signature', {});
    return json({ error: 'Invalid signature' }, 401);
  }

  let info;
  try {
    info = await interpretWebhook(raw);
  } catch {
    return json({ error: 'Invalid payload' }, 400);
  }
  const admin = serviceClient(config);
  const { data: isNew, error: recordError } = await admin.rpc('payment_record_event', {
    p_provider: 'safepay',
    p_event_id: info.eventId,
    p_event_type: info.type,
    p_payload: JSON.parse(raw),
  });
  if (recordError) {
    log('payments_webhook.store_failed', { message: recordError.message });
    return json({ error: 'Retry later' }, 500);
  }
  if (!isNew) return json({ received: true, duplicate: true });
  if (!info.tracker || info.outcome === 'ignored') {
    log('payments_webhook.ignored', { type: info.type });
    return json({ received: true });
  }

  const { data: payment } = await admin
    .from('payments')
    .select('amount')
    .eq('provider', 'safepay')
    .eq('provider_payment_id', info.tracker)
    .maybeSingle();
  if (!payment) {
    log('payments_webhook.unknown_tracker', { type: info.type });
    return json({ received: true });
  }

  if (info.outcome === 'failed') {
    await admin.rpc('payment_fail', {
      p_provider: 'safepay',
      p_tracker: info.tracker,
      p_reason: `Safepay reported ${info.type}`,
    });
    return json({ received: true });
  }

  // The tracker was created server-side for the stored amount; if Safepay reports an amount it
  // must match exactly.
  const { data: result, error } = await admin.rpc('payment_confirm', {
    p_provider: 'safepay',
    p_tracker: info.tracker,
    p_amount: info.amountMinor ?? payment.amount,
    p_event_id: info.eventId,
  });
  if (error) {
    log('payments_webhook.confirm_failed', { message: error.message });
    return json({ error: 'Retry later' }, 500);
  }
  log('payments_webhook.ok', { type: info.type, result });
  return json({ received: true, result });
});
