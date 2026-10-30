import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return (
    <NotificationsScreen
      app="rider"
      onOpen={(data) =>
        typeof data.ticket_id === 'string'
          ? router.push({ pathname: '/support/[id]', params: { id: data.ticket_id } })
          : router.navigate('/')
      }
    />
  );
}
