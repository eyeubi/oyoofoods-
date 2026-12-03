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
  useT,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

export default function MenuTab() {
  const { client } = useAuth();
  const { store, currency, canEditMenu } = useCurrentStore();
  const t = useT();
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

  async function toggle(productId: string, available: boolean, backNextOpening = true) {
    setNotice(null);
    setMenu((m) =>
      m
        ? {
            ...m,
            sections: m.sections.map((s) => ({
              ...s,
              products: s.products.map((p) =>
                p.id === productId
                  ? { ...p, is_available: available, available_again_at: null }
                  : p,
              ),
            })),
          }
        : m,
    );
    const r = await setProductAvailability(client, productId, available, backNextOpening);
    if (!r.ok) {
      setNotice(r.error);
      await load();
      return;
    }
    const saved = r.data;
    setMenu((m) =>
      m
        ? {
            ...m,
            sections: m.sections.map((s) => ({
              ...s,
              products: s.products.map((p) =>
                p.id === productId
                  ? {
                      ...p,
                      is_available: saved.is_available,
                      available_again_at: saved.available_again_at,
                    }
                  : p,
              ),
            })),
          }
        : m,
    );
  }

  if (error && !menu) return <ErrorState message={error} onRetry={load} />;
  if (!menu) return <LoadingState />;

  return (
    <SectionList
      style={styles.fill}
      sections={menu.sections.map((s) => ({
        key: s.kind ?? s.id ?? 'other',
        title: s.kind === 'combos' ? t('menu.combos') : s.name,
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
                title={t('menu.addItem')}
                fullWidth={false}
                onPress={() => router.push('/menu/product')}
              />
              <Button
                title={t('menu.addCombo')}
                variant="secondary"
                fullWidth={false}
                onPress={() => router.push('/menu/combo')}
              />
              <Button
                title={t('menu.categories')}
                variant="secondary"
                fullWidth={false}
                onPress={() => router.push('/menu/categories')}
              />
            </Row>
          ) : (
            <Alert tone="info" message={t('menu.staffNote')} />
          )}
        </View>
      }
      ListEmptyComponent={<EmptyState title={t('menu.empty')} message={t('menu.emptyBody')} />}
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
            onPress={() =>
              router.push({
                pathname: item.is_combo ? '/menu/combo' : '/menu/product',
                params: { id: item.id },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={t('menu.editA11y', { name: item.name })}
          >
            {item.image_url ? (
              <Image source={item.image_url} style={styles.thumb} contentFit="cover" />
            ) : null}
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{item.name}</AppText>
              {item.is_combo ? (
                <AppText variant="caption" muted numberOfLines={2}>
                  {item.combo_items.map((x) => `${x.quantity}× ${x.name}`).join(' · ')}
                </AppText>
              ) : null}
              <AppText variant="caption" muted>
                {formatMoney(item.is_combo ? item.price : item.list_price, currency)}
                {item.deal_percent ? ` · ${t('itemDeal.percent', { percent: item.deal_percent })}` : ''}
                {item.variants.length
                  ? ` · ${t('menu.optionsCount', { count: item.variants.length })}`
                  : ''}
                {item.addon_groups.length
                  ? ` · ${t('menu.extrasCount', { count: item.addon_groups.length })}`
                  : ''}
                {item.stock_quantity !== null
                  ? ` · ${t('menu.stockCount', { count: item.stock_quantity })}`
                  : ''}
              </AppText>
            </View>
          </Pressable>
          <View style={styles.toggle}>
            <AppText variant="small" muted>
              {item.is_available
                ? t('menu.inStock')
                : item.available_again_at
                  ? t('menu.backAt', {
                      time: new Date(item.available_again_at).toLocaleString([], {
                        weekday: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    })
                  : t('menu.soldOut')}
            </AppText>
            {!item.is_available ? (
              <Pressable
                onPress={() => void toggle(item.id, false, !item.available_again_at)}
                accessibilityRole="button"
                hitSlop={8}
              >
                <AppText variant="small" color={theme.colors.primaryPressed}>
                  {item.available_again_at ? t('menu.keepOff') : t('menu.backTomorrow')}
                </AppText>
              </Pressable>
            ) : null}
            <Switch
              value={item.is_available}
              onValueChange={(v) => toggle(item.id, v)}
              trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
              thumbColor={theme.colors.surface}
              accessibilityLabel={t('menu.availableA11y', { name: item.name })}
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
