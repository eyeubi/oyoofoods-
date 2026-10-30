import { router } from 'expo-router';
import { SupportListScreen } from '@oyoo/ui';

export default function SupportList() {
  return (
    <SupportListScreen
      intro="Questions about a delivery, your earnings or your account? Message our rider support team."
      onNew={() => router.push('/support/new')}
      onOpen={(id) => router.push({ pathname: '/support/[id]', params: { id } })}
    />
  );
}
