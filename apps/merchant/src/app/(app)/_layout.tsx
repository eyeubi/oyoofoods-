import { Stack } from 'expo-router';
import { AccessGate } from '@oyoo/ui';

export default function AppLayout() {
  return (
    <AccessGate role="merchant">
      <Stack screenOptions={{ headerShown: false }} />
    </AccessGate>
  );
}
