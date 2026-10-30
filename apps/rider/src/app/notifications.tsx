import { router } from 'expo-router';
import { NotificationsScreen } from '@oyoo/ui';

export default function Notifications() {
  return <NotificationsScreen app="rider" onOpen={() => router.navigate('/')} />;
}
