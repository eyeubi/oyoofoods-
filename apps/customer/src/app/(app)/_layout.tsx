import { Stack } from 'expo-router';
import { ensureCustomerRole } from '@oyoo/api-client';
import { AccessGate, useAuth } from '@oyoo/ui';

export default function AppLayout() {
  const { client } = useAuth();
  return (
    <AccessGate
      role="customer"
      onMissingRole={{
        label: 'Use this account to order food',
        run: async () => {
          await ensureCustomerRole(client);
        },
      }}
    >
      <Stack screenOptions={{ headerShown: false }} />
    </AccessGate>
  );
}
