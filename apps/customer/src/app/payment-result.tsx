import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Safepay's return deep link. Normally the in-app browser session consumes it; if the system opens
 * the app with it instead, forward to the order so nothing lands on an unknown route.
 */
export default function PaymentResult() {
  const { order, status } = useLocalSearchParams<{ order?: string; status?: string }>();
  if (order) {
    return (
      <Redirect
        href={{ pathname: '/orders/[id]', params: { id: order, payment: status ?? 'pending' } }}
      />
    );
  }
  return <Redirect href="/orders" />;
}
