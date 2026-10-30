import { router } from 'expo-router';
import { SupportListScreen } from '@oyoo/ui';

export default function SupportList() {
  return (
    <SupportListScreen
      intro="Problem with an order, a payment or your account? Send us a message and our team will reply here. For an order, it is fastest to use “Get help” on the order itself."
      onNew={() => router.push('/support/new')}
      onOpen={(id) => router.push({ pathname: '/support/[id]', params: { id } })}
    />
  );
}
