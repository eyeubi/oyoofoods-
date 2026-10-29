import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { getStoreMenu, setProductAvailability, type StoreDetail } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Row,
  useAuth,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

export default function MenuTab() {
  const { client } = useAuth();
  const { store, currency, canEditMenu } = useCurrentStore();
  const [menu, setMenu] = useState<StoreDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const r = await getStoreMenu(client, store.id);
    if (r.ok) {
      setMenu(r.data);
      setError(null);
    } else setError(r.error);
  }, [client, store.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function toggle(productId: string, available: boolean) {
    setNotice(null);
    setMenu((m) =>
      m
        ? {
            ...m,
            sections: m.sections.map((s) => ({
              ...s,
              products: s.products.map((p) =>
                p.id === productId ? { ...p, is_available: available } : p,
              ),
            })),
          }
        : m,
    );
    const r = await setProductAvailability(client, productId, available);
    if (!r.ok) {
      setNotice(r.error);
      await load();
    }
  }

  if (error && !menu) return <ErrorState message={error} onRetry={load} />;
  if (!menu) return <LoadingState />;

  return (
    <SectionList
      style={styles.fill}
      sections={menu.sections.map((s) => ({
        key: s.id ?? 'other',
        title: s.name,
        data: s.products,
      }))}
      keyExtractor={(p) => p.id}
      contentContainerStyle={styles.list}
      stickySectionHeadersEnabled={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={theme.colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          {notice ? <Alert message={notice} /> : null}
          {canEditMenu ? (
            <Row>
              <Button
                title="Add item"
                fullWidth={false}
                onPress={() => router.push('/menu/product')}
              />
              <Button
                title="Categories"
                variant="secondary"
                fullWidth={false}
                onPress={() => router.push('/menu/categories')}
              />
            </Row>
          ) : (
            <Alert
              tone="info"
              message="Staff accounts can view the menu. Ask the store owner or a manager to change items or availability."
            />
          )}
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          title="Your menu is empty"
          message="Add your first dish to start receiving orders."
        />
      }
      renderSectionHeader={({ section }) => (
        <AppText variant="h3" style={styles.section} accessibilityRole="header">
          {section.title}
        </AppText>
      )}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <Pressable
            style={styles.rowMain}
            disabled={!canEditMenu}
            onPress={() => router.push({ pathname: '/menu/product', params: { id: item.id } })}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${item.name}`}
          >
            {item.image_url ? (
              <Image source={item.image_url} style={styles.thumb} contentFit="cover" />
            ) : null}
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{item.name}</AppText>
              <AppText variant="caption" muted>
                {formatMoney(item.price, currency)}
                {item.variants.length ? ` · ${item.variants.length} options` : ''}
                {item.addon_groups.length ? ` · ${item.addon_groups.length} extras groups` : ''}
                {item.stock_quantity !== null ? ` · ${item.stock_quantity} in stock` : ''}
              </AppText>
            </View>
          </Pressable>
          <View style={styles.toggle}>
            <AppText variant="small" muted>
              {item.is_available ? 'In stock' : 'Sold out'}
            </AppText>
            <Switch
              value={item.is_available}
              onValueChange={(v) => toggle(item.id, v)}
              disabled={!canEditMenu}
              trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
              thumbColor={theme.colors.surface}
              accessibilityLabel={`${item.name} available`}
            />
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.sm, flexGrow: 1 },
  section: { marginTop: theme.spacing.lg, marginBottom: theme.spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: theme.minTouchTarget,
  },
  thumb: { width: 52, height: 52, borderRadius: theme.radii.sm },
  toggle: { alignItems: 'center' },
});
