import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return (
    <NotificationsScreen
      app="customer"
      onOpen={(data, type) => {
        if (type === 'order.message' && typeof data.order_id === 'string') {
          router.push({ pathname: '/chat/[id]', params: { id: data.order_id } });
        } else if (typeof data.ticket_id === 'string') {
          router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        } else if (typeof data.order_id === 'string') {
          router.push({ pathname: '/orders/[id]', params: { id: data.order_id } });
        }
      }}
    />
  );
}
