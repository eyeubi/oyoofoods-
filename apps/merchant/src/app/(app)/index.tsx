import { useCallback, useEffect, useState } from 'react';
import { FlatList } from 'react-native';
import { toErrorMessage } from '@oyoo/api-client';
import type { ApprovalStatus } from '@oyoo/types';
import {
  ApprovalBadge,
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Logo,
  Screen,
  useAuth,
} from '@oyoo/ui';

interface MyStore {
  role: string;
  store: { id: string; name: string; city: string; status: ApprovalStatus };
}

/** Phase 1 home: lists stores this merchant belongs to (RLS-scoped). Store management arrives in Phase 3. */
export default function MerchantHome() {
  const { client, session, signOut } = useAuth();
  const [stores, setStores] = useState<MyStore[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const { data, error: e } = await client
      .from('store_members')
      .select('role, store:stores(id, name, city, status)')
      .eq('user_id', session?.user.id ?? '');
    if (e) setError(toErrorMessage(e));
    else setStores((data ?? []) as unknown as MyStore[]);
  }, [client, session?.user.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!stores) return <LoadingState />;

  return (
    <Screen>
      <Logo size={48} subtitle="Merchant" />
      <FlatList
        data={stores}
        keyExtractor={(s) => s.store.id}
        contentContainerStyle={{ gap: 12, flexGrow: 1 }}
        onRefresh={load}
        refreshing={false}
        ListEmptyComponent={
          <EmptyState
            title="No stores yet"
            message="Store registration opens in the next release. Our team will review new stores before they go live."
          />
        }
        renderItem={({ item }) => (
          <Card>
            <AppText variant="h3">{item.store.name}</AppText>
            <AppText muted>
              {item.store.city} · {item.role}
            </AppText>
            <ApprovalBadge status={item.store.status} />
          </Card>
        )}
      />
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Screen>
  );
}
