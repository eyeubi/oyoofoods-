import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return (
    <NotificationsScreen
      app="merchant"
      onOpen={(data, type) => {
        if (typeof data.ticket_id === 'string') {
          router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } });
        } else if (type === 'store.member_joined') router.push('/store/team');
        else if (type === 'store.deal') router.push('/store/deal');
        else if (typeof data.order_id === 'string') {
          router.push({ pathname: '/orders/[id]', params: { id: data.order_id } });
        }
      }}
    />
  );
}
