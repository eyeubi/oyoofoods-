import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return (
    <NotificationsScreen
      app="merchant"
      onOpen={(data, type) => {
        if (type === 'store.member_joined') router.push('/store/team');
        else if (typeof data.order_id === 'string') {
          router.push({ pathname: '/orders/[id]', params: { id: data.order_id } });
        }
      }}
    />
  );
}
