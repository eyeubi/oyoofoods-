import { useCallback } from 'react';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { OrderChatScreen } from '@oyoo/ui';

export default function OrderChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const onTitle = useCallback((title: string) => navigation.setOptions({ title }), [navigation]);
  return <OrderChatScreen orderId={id} role="customer" onTitle={onTitle} />;
}
