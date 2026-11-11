import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return (
    <NotificationsScreen
      app="rider"
      onOpen={(data, type) => {
        if (type === 'delivery.message' && typeof data.order_id === 'string') {
          router.push({ pathname: '/chat/[id]', params: { id: data.order_id } });
        } else if (type === 'rider.tip') {
          router.navigate('/earnings');
        } else if (typeof data.ticket_id === 'string') {
          router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        } else {
          router.navigate('/');
        }
      }}
    />
  );
}
