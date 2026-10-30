import { router } from 'expo-router';
import { SupportListScreen } from '@oyoo/ui';

export default function SupportList() {
  return (
    <SupportListScreen
      intro="Questions about orders, payouts or your store? Message our merchant support team."
      onNew={() => router.push('/support/new')}
      onOpen={(id) => router.push({ pathname: '/support/[id]', params: { id } })}
    />
  );
}
