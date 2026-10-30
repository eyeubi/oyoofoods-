import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { startOnlinePayment, type OyooClient } from '@oyoo/api-client';

export type PaymentOutcome = 'paid' | 'pending' | 'cancelled' | 'refund' | 'dismissed';

/**
 * Opens Safepay's hosted checkout in an in-app browser session and waits for the redirect back
 * to the app. The outcome is only a hint for the UI: the order screen always re-reads the
 * payment state from the database, which is updated by the server after verifying Safepay.
 */
export async function payOnline(
  client: OyooClient,
  orderId: string,
): Promise<{ ok: true; outcome: PaymentOutcome } | { ok: false; error: string }> {
  const returnUrl = Linking.createURL('payment-result');
  const started = await startOnlinePayment(client, orderId, returnUrl);
  if (!started.ok) return started;
  const result = await WebBrowser.openAuthSessionAsync(started.data.checkout_url, returnUrl);
  if (result.type !== 'success') return { ok: true, outcome: 'dismissed' };
  const status = Linking.parse(result.url).queryParams?.status;
  const outcome: PaymentOutcome =
    status === 'paid' || status === 'cancelled' || status === 'refund' ? status : 'pending';
  return { ok: true, outcome };
}

export const PAYMENT_MESSAGES: Record<
  PaymentOutcome,
  { tone: 'success' | 'info' | 'warning'; text: string }
> = {
  paid: { tone: 'success', text: 'Payment received. The restaurant has your order.' },
  pending: {
    tone: 'info',
    text: 'We are confirming your payment with the bank. This screen updates automatically.',
  },
  cancelled: { tone: 'warning', text: 'Payment was cancelled. You can try again below.' },
  refund: {
    tone: 'warning',
    text: 'Your payment arrived after the order expired. A full refund has been queued.',
  },
  dismissed: { tone: 'info', text: 'Payment not completed. You can try again below.' },
};
