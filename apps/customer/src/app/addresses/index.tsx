import { useState } from 'react';
import { Alert as NativeAlert, FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { deleteAddress, setDefaultAddress } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Badge, Button, EmptyState, useAuth, useT } from '@oyoo/ui';
import { addressLabel } from '@/i18n/helpers';
import { useAppState } from '@/state/app';

export default function Addresses() {
  const { client, session } = useAuth();
  const t = useT();
  const { addresses, refreshAddresses, deliveryPoint, selectAddress } = useAppState();
  const [error, setError] = useState<string | null>(null);

  async function makeDefault(id: string) {
    setError(null);
    const r = await setDefaultAddress(client, session!.user.id, id);
    if (!r.ok) setError(r.error);
    await refreshAddresses();
  }

  function remove(id: string, label: string) {
    NativeAlert.alert(
      t('addresses.deleteTitle', { label: addressLabel(t, label) }),
      t('addresses.deleteBody'),
      [
        { text: t('addresses.keep'), style: 'cancel' },
        {
          text: t('addresses.delete'),
          style: 'destructive',
          onPress: async () => {
            const r = await deleteAddress(client, id);
            if (!r.ok) setError(r.error);
            await refreshAddresses();
          },
        },
      ],
    );
  }

  return (
    <View style={styles.fill}>
      <FlatList
        data={addresses}
        keyExtractor={(a) => a.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={error ? <Alert message={error} /> : undefined}
        ListEmptyComponent={
          <EmptyState title={t('addresses.empty')} message={t('addresses.emptyBody')} />
        }
        renderItem={({ item }) => {
          const selected = deliveryPoint?.addressId === item.id;
          return (
            <View style={[styles.card, selected && { borderColor: theme.colors.primary }]}>
              <View style={styles.titleRow}>
                <AppText variant="bodyStrong" style={{ flex: 1 }}>
                  {addressLabel(t, item.label)}
                </AppText>
                {item.is_default ? <Badge label={t('addresses.default')} tone="brand" /> : null}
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
                  title={selected ? t('addresses.deliveringHere') : t('addresses.deliverHere')}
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
                    title={t('addresses.makeDefault')}
                    variant="ghost"
                    fullWidth={false}
                    onPress={() => makeDefault(item.id)}
                  />
                ) : null}
                <Button
                  title={t('addresses.delete')}
                  variant="ghost"
                  fullWidth={false}
                  onPress={() => remove(item.id, item.label)}
                />
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          <Button title={t('addresses.addNew')} onPress={() => router.push('/addresses/new')} />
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
