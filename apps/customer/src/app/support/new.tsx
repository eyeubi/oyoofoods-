import { router, useLocalSearchParams } from 'expo-router';
import { NewSupportRequestScreen, SUPPORT_TOPICS } from '@oyoo/ui';

export default function NewSupportRequest() {
  const { order, orderNumber } = useLocalSearchParams<{ order?: string; orderNumber?: string }>();
  return (
    <NewSupportRequestScreen
      app="customer"
      topics={SUPPORT_TOPICS.customer}
      order={order && orderNumber ? { id: order, number: orderNumber } : null}
      onCreated={(id) => router.replace({ pathname: '/support/[id]', params: { id } })}
    />
  );
}
