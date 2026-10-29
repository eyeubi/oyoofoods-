import { useState } from 'react';
import { Alert as NativeAlert, FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { deleteAddress, setDefaultAddress } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Badge, Button, EmptyState, useAuth } from '@oyoo/ui';
import { useAppState } from '@/state/app';

export default function Addresses() {
  const { client, session } = useAuth();
  const { addresses, refreshAddresses, deliveryPoint, selectAddress } = useAppState();
  const [error, setError] = useState<string | null>(null);

  async function makeDefault(id: string) {
    setError(null);
    const r = await setDefaultAddress(client, session!.user.id, id);
    if (!r.ok) setError(r.error);
    await refreshAddresses();
  }

  function remove(id: string, label: string) {
    NativeAlert.alert(`Delete "${label}"?`, 'Past orders keep their own copy of the address.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const r = await deleteAddress(client, id);
          if (!r.ok) setError(r.error);
          await refreshAddresses();
        },
      },
    ]);
  }

  return (
    <View style={styles.fill}>
      <FlatList
        data={addresses}
        keyExtractor={(a) => a.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={error ? <Alert message={error} /> : undefined}
        ListEmptyComponent={
          <EmptyState
            title="No saved addresses"
            message="Add an address to see restaurants that deliver to you."
          />
        }
        renderItem={({ item }) => {
          const selected = deliveryPoint?.addressId === item.id;
          return (
            <View style={[styles.card, selected && { borderColor: theme.colors.primary }]}>
              <View style={styles.titleRow}>
                <AppText variant="bodyStrong" style={{ flex: 1 }}>
                  {item.label}
                </AppText>
                {item.is_default ? <Badge label="Default" tone="brand" /> : null}
              </View>
              <AppText muted>
                {[item.line1, item.line2, item.city].filter(Boolean).join(', ')}
              </AppText>
              {item.instructions ? (
                <AppText variant="caption" muted>
                  {item.instructions}
                </AppText>
              ) : null}
              <View style={styles.actions}>
                <Button
                  title={selected ? 'Delivering here' : 'Deliver here'}
                  fullWidth={false}
                  variant={selected ? 'primary' : 'secondary'}
                  disabled={selected}
                  onPress={() => {
                    selectAddress(item.id);
                    router.back();
                  }}
                />
                {!item.is_default ? (
                  <Button
                    title="Make default"
                    variant="ghost"
                    fullWidth={false}
                    onPress={() => makeDefault(item.id)}
                  />
                ) : null}
                <Button
                  title="Delete"
                  variant="ghost"
                  fullWidth={false}
                  onPress={() => remove(item.id, item.label)}
                />
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          <Button title="Add new address" onPress={() => router.push('/addresses/new')} />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md, flexGrow: 1 },
  card: {
    padding: theme.spacing.lg,
    gap: theme.spacing.xs,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
});
