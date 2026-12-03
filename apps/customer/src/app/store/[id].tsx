import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { getStoreMenu, type MenuProduct, type StoreDetail } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { palette, theme } from '@oyoo/theme';
import { Alert, AppText, Badge, ErrorState, LoadingState, useAuth, useT } from '@oyoo/ui';
import { CartBar } from '@/components/CartBar';
import { StoreHeader } from '@/components/StoreHeader';
import { StoreReviews } from '@/components/StoreReviews';
import { useAppState } from '@/state/app';
import { useFavorites } from '@/state/favorites';
import { menuCache } from '@/state/menuCache';

export default function StoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client, status } = useAuth();
  const t = useT();
  const { currency } = useAppState();
  const { isFavorite, toggle } = useFavorites();
  const [store, setStore] = useState<StoreDetail | null>(menuCache.get(id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState(0);
  const listRef = useRef<ComponentRef<typeof SectionList<MenuProduct>>>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await getStoreMenu(client, id);
    if (r.ok) {
      menuCache.set(r.data);
      setStore(r.data);
    } else setError(r.error);
  }, [client, id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !store) return <ErrorState message={error} onRetry={load} />;
  if (!store) return <LoadingState />;

  // The combo deals section has its own title in the app's language.
  const sectionName = (s: { name: string; kind?: 'combos' }) =>
    s.kind === 'combos' ? t('storePage.deals') : s.name;
  const fromPrice = (p: MenuProduct) =>
    p.variants.length
      ? Math.min(...p.variants.filter((v) => v.is_available).map((v) => v.price), p.price)
      : p.price;
  // The menu price before the item's discount, for the struck-through price.
  const fromListPrice = (p: MenuProduct) =>
    p.variants.length
      ? Math.min(...p.variants.filter((v) => v.is_available).map((v) => v.list_price), p.list_price)
      : p.list_price;

  return (
    <View style={styles.fill}>
      <Stack.Screen
        options={{
          title: store.name,
          headerRight:
            status === 'signedIn'
              ? () => (
                  <Pressable
                    onPress={() => void toggle(store.id)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isFavorite(store.id)
                        ? t('storePage.removeFavourite')
                        : t('storePage.saveFavourite')
                    }
                    hitSlop={12}
                  >
                    <Ionicons
                      name={isFavorite(store.id) ? 'heart' : 'heart-outline'}
                      size={24}
                      color={theme.colors.primary}
                    />
                  </Pressable>
                )
              : undefined,
        }}
      />
      <SectionList
        ref={listRef}
        onScrollToIndexFailed={() => undefined}
        sections={store.sections.map((s) => ({
          key: s.kind ?? s.id ?? 'other',
          title: sectionName(s),
          data: s.products,
        }))}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <StoreHeader
              store={store}
              currency={currency}
              sections={store.sections.map(sectionName)}
              active={activeSection}
              onJump={(index) => {
                setActiveSection(index);
                listRef.current?.scrollToLocation({
                  sectionIndex: index,
                  itemIndex: 0,
                  viewOffset: 8,
                });
              }}
            />
            {!store.is_open ? <Alert tone="warning" message={t('storePage.closedBody')} /> : null}
            {store.is_open && store.busy_extra_minutes > 0 ? (
              <Alert tone="info" message={t('storePage.busy')} />
            ) : null}
            {store.hours.length ? (
              <AppText variant="small" muted>
                {t('storePage.hours', {
                  hours: [...store.hours]
                    .sort((a, b) => a.day_of_week - b.day_of_week)
                    .map(
                      (h) =>
                        `${t(`storePage.day.${h.day_of_week}`)} ${h.opens_at.slice(0, 5)}–${h.closes_at.slice(0, 5)}`,
                    )
                    .join(', '),
                })}
              </AppText>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <AppText variant="h3" style={styles.sectionHeader} accessibilityRole="header">
            {section.title}
          </AppText>
        )}
        ListEmptyComponent={<AppText muted>{t('storePage.menuEmpty')}</AppText>}
        ListFooterComponent={<StoreReviews storeId={store.id} />}
        renderItem={({ item }) => {
          const disabled = !item.is_available || !store.is_open;
          return (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/product/[id]',
                  params: { id: item.id, storeId: store.id },
                })
              }
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              accessibilityLabel={`${item.name}, ${formatMoney(fromPrice(item), currency)}${item.is_available ? '' : `, ${t('product.unavailable')}`}`}
              style={({ pressed }) => [
                styles.product,
                pressed && { opacity: 0.8 },
                disabled && { opacity: 0.55 },
              ]}
            >
              <View style={styles.productText}>
                <AppText variant="bodyStrong">{item.name}</AppText>
                {item.is_combo ? (
                  <AppText variant="caption" muted numberOfLines={2}>
                    {item.combo_items.map((x) => `${x.quantity}× ${x.name}`).join(' · ')}
                  </AppText>
                ) : null}
                {item.description ? (
                  <AppText variant="caption" muted numberOfLines={2}>
                    {item.description}
                  </AppText>
                ) : null}
                <View style={styles.priceRow}>
                  <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
                    {item.variants.length
                      ? t('storePage.from', { price: formatMoney(fromPrice(item), currency) })
                      : formatMoney(fromPrice(item), currency)}
                  </AppText>
                  {item.deal_percent ? (
                    <>
                      <AppText variant="small" muted style={styles.strike}>
                        {formatMoney(fromListPrice(item), currency)}
                      </AppText>
                      <View style={styles.offPill}>
                        <AppText variant="small" color={palette.white} style={styles.offText}>
                          {t('carousel.off', { percent: item.deal_percent })}
                        </AppText>
                      </View>
                    </>
                  ) : null}
                </View>
                {!item.is_available ? (
                  <Badge
                    label={
                      item.available_again_at
                        ? t('storePage.backAt', {
                            time: new Date(item.available_again_at).toLocaleString([], {
                              weekday: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            }),
                          })
                        : t('storePage.soldOut')
                    }
                    tone="neutral"
                  />
                ) : null}
              </View>
              {item.image_url ? (
                <Image
                  source={item.image_url}
                  style={styles.thumb}
                  contentFit="cover"
                  transition={150}
                />
              ) : null}
            </Pressable>
          );
        }}
      />
      <CartBar />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.sm, paddingBottom: theme.spacing.xxxl },
  header: { gap: theme.spacing.sm, marginBottom: theme.spacing.sm },
  cover: { height: 180, borderRadius: theme.radii.lg },
  sectionHeader: { marginTop: theme.spacing.lg, marginBottom: theme.spacing.xs },
  product: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  productText: { flex: 1, gap: theme.spacing.xxs },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  strike: { textDecorationLine: 'line-through' },
  offPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: theme.radii.pill,
    backgroundColor: palette.brand,
  },
  offText: { fontWeight: '800' },
  thumb: { width: 88, height: 88, borderRadius: theme.radii.md },
});
