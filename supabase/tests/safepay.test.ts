import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildCheckoutUrl,
  buildInitRequest,
  fromSafepayAmount,
  interpretWebhook,
  isAllowedReturnUrl,
  parseInitResponse,
  verifyRedirectSignature,
  verifyWebhookSignature,
  withParams,
} from '../functions/_shared/safepay';

// Reference signatures computed with Node's crypto exactly as Safepay's Node SDK does.
const sha256 = (key: string, msg: string) => createHmac('sha256', key).update(msg).digest('hex');
const sha512 = (key: string, msg: string) => createHmac('sha512', key).update(msg).digest('hex');

describe('Safepay helpers', () => {
  it('builds the tracker request in major units and rejects unsupported currencies', () => {
    const r = buildInitRequest({
      environment: 'sandbox',
      apiKey: 'sec_pub',
      amountMinor: 123450,
      currency: 'PKR',
    });
    expect(r.url).toBe('https://sandbox.api.getsafepay.com/order/v1/init');
    expect(r.body).toEqual({
      client: 'sec_pub',
      amount: 1234.5,
      currency: 'PKR',
      environment: 'sandbox',
    });
    expect(() =>
      buildInitRequest({ environment: 'sandbox', apiKey: 'k', amountMinor: 100, currency: 'EUR' }),
    ).toThrow();
    expect(() =>
      buildInitRequest({ environment: 'sandbox', apiKey: 'k', amountMinor: 0, currency: 'PKR' }),
    ).toThrow();
    expect(parseInitResponse({ data: { token: 'track_abc' } })).toBe('track_abc');
    expect(parseInitResponse({ status: { errors: ['bad'] } })).toBeNull();
    expect(fromSafepayAmount('1234.50')).toBe(123450);
    expect(fromSafepayAmount(undefined)).toBeNull();
  });

  it('builds the hosted checkout URL like the official SDK', () => {
    const url = new URL(
      buildCheckoutUrl({
        environment: 'production',
        tracker: 'track_1',
        orderId: 'OY1',
        redirectUrl: 'https://x.supabase.co/functions/v1/payments-return?order=1',
        cancelUrl: 'https://x/c',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://getsafepay.com/checkout/pay');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      beacon: 'track_1',
      env: 'production',
      order_id: 'OY1',
      webhooks: 'true',
    });
  });

  it('accepts only a correct redirect signature', async () => {
    const sig = sha256('v1secret', 'track_1');
    expect(await verifyRedirectSignature('track_1', sig, 'v1secret')).toBe(true);
    expect(await verifyRedirectSignature('track_1', sig.toUpperCase(), 'v1secret')).toBe(true);
    expect(await verifyRedirectSignature('track_2', sig, 'v1secret')).toBe(false);
    expect(await verifyRedirectSignature('track_1', sig, 'other')).toBe(false);
    expect(await verifyRedirectSignature('track_1', '', 'v1secret')).toBe(false);
  });

  it('verifies webhook signatures over the raw body or the data object', async () => {
    const raw = '{"type":"payment.succeeded","data":{"tracker":"track_1","amount":12.5}}';
    expect(await verifyWebhookSignature(raw, sha512('whsec', raw), 'whsec')).toBe(true);
    const dataSig = sha512('whsec', JSON.stringify({ tracker: 'track_1', amount: 12.5 }));
    expect(await verifyWebhookSignature(raw, dataSig, 'whsec')).toBe(true);
    expect(await verifyWebhookSignature(raw, sha512('nope', raw), 'whsec')).toBe(false);
    expect(
      await verifyWebhookSignature(raw.replace('12.5', '1.5'), sha512('whsec', raw), 'whsec'),
    ).toBe(false);
    expect(await verifyWebhookSignature(raw, null, 'whsec')).toBe(false);
    expect(await verifyWebhookSignature('not json', 'abc', 'whsec')).toBe(false);
  });

  it('reads tracker, outcome and amount from v1 and v3 shaped payloads', async () => {
    const v3 = await interpretWebhook(
      '{"id":"evt_1","type":"payment.succeeded","data":{"tracker":"track_1","amount":"12.50"}}',
    );
    expect(v3).toEqual({
      eventId: 'evt_1',
      type: 'payment.succeeded',
      outcome: 'succeeded',
      tracker: 'track_1',
      amountMinor: 1250,
    });
    const v1 = await interpretWebhook(
      '{"data":{"type":"payment:created","notification":{"tracker":"track_2","amount":99}}}',
    );
    expect(v1).toMatchObject({ outcome: 'succeeded', tracker: 'track_2', amountMinor: 9900 });
    expect(v1.eventId).toMatch(/^sha256:/);
    expect(
      (await interpretWebhook('{"type":"payment.failed","data":{"tracker":"t3"}}')).outcome,
    ).toBe('failed');
    expect((await interpretWebhook('{"type":"refund.created","data":{}}')).outcome).toBe('ignored');
  });

  it('redirects only to the app’s own deep links', () => {
    const allowed = 'oyoo-customer://,exp://';
    expect(isAllowedReturnUrl('oyoo-customer://payment-result', allowed)).toBe(true);
    expect(isAllowedReturnUrl('exp://192.168.1.5:8081/--/payment-result', allowed)).toBe(true);
    expect(isAllowedReturnUrl('https://evil.example/', allowed)).toBe(false);
    expect(isAllowedReturnUrl(undefined, allowed)).toBe(false);
    expect(withParams('oyoo-customer://payment-result', { status: 'paid' })).toBe(
      'oyoo-customer://payment-result?status=paid',
    );
    expect(withParams('exp://h/--/p?x=1', { status: 'paid' })).toBe('exp://h/--/p?x=1&status=paid');
  });
});
