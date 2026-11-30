import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { listStores, type StoreSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, palette, theme } from '@oyoo/theme';
import {
  AppText,
  EmptyState,
  ErrorState,
  FOOD_PHOTOS,
  LoadingState,
  useAuth,
  useOnReconnect,
  useT,
} from '@oyoo/ui';
import { CartBar } from '@/components/CartBar';
import { Gradient } from '@/components/home/Decor';
import {
  HOME_CHEF_CATEGORY,
  SERVICE_CATEGORY,
  SHOP_CATEGORIES,
  ServiceTiles,
} from '@/components/home/HomeShop';
import type { ServiceKind } from '@/components/home/ServiceIcons';
import { useAppState } from '@/state/app';
import { dealPercent, useLiveDeals } from '@/state/deals';

const KINDS: ServiceKind[] = ['food', 'mart', 'grocery', 'health'];
const isShop = (s: StoreSummary) => s.categories.some((c) => SHOP_CATEGORIES.has(c));

/**
 * One of the four main products (Food, Oyoo Mart, Grocery, Health & Beauty): its restaurants or
 * shops in a two-column grid, with the product tiles on top to switch between them.
 */
export default function BrowseScreen() {
  const params = useLocalSearchParams<{ kind: string }>();
  const kind: ServiceKind = KINDS.includes(params.kind as ServiceKind)
    ? (params.kind as ServiceKind)
    : 'food';
  const { client } = useAuth();
  const { deliveryPoint, currency } = useAppState();
  const deals = useLiveDeals();
  const t = useT();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const lat = deliveryPoint?.latitude ?? null;
  const lng = deliveryPoint?.longitude ?? null;

  const load = useCallback(async () => {
    setError(null);
    const r = await listStores(client, {
      lat,
      lng,
      category: SERVICE_CATEGORY[kind],
      sort: 'recommended',
      limit: 60,
    });
    if (!r.ok) {
      setError(r.error);
      return;
    }
    // Food is every restaurant (home chefs included) but no shops.
    setStores(kind === 'food' ? r.data.filter((s) => !isShop(s)) : r.data);
  }, [client, lat, lng, kind]);

  useEffect(() => {
    setStores(null);
    void load();
  }, [load]);
  useOnReconnect(() => void load());

  const title = t(`home.svc.${kind}`);
  const sorted = useMemo(
    () => (stores ?? []).slice().sort((a, b) => Number(b.is_open) - Number(a.is_open)),
    [stores],
  );

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title }} />
      <FlatList
        data={sorted}
        keyExtractor={(s) => s.id}
        numColumns={2}
        columnWrapperStyle={styles.column}
        contentContainerStyle={styles.list}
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
          <View style={styles.header}>
            <ServiceTiles
              selected={kind}
              onSelect={(next) => {
                if (next !== kind) router.setParams({ kind: next });
              }}
            />
            {stores?.length ? (
              <AppText variant="small" muted>
                {t('browse.count', { count: stores.length })}
              </AppText>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          error ? (
            <ErrorState message={error} onRetry={load} />
          ) : !stores ? (
            <LoadingState />
          ) : (
            <EmptyState title={t('browse.emptyTitle', { name: title })} message={t('browse.emptyBody')} />
          )
        }
        renderItem={({ item, index }) => (
          <GridCard
            store={item}
            index={index}
            currency={currency}
            percent={dealPercent(deals.get(item.id))}
            homeChef={item.categories.includes(HOME_CHEF_CATEGORY)}
          />
        )}
      />
      <CartBar />
    </View>
  );
}

function GridCard({
  store,
  index,
  currency,
  percent,
  homeChef,
}: {
  store: StoreSummary;
  index: number;
  currency: string;
  percent: number | null;
  homeChef: boolean;
}) {
  const t = useT();
  const photo = store.cover_url
    ? { uri: store.cover_url }
    : FOOD_PHOTOS.plates[index % FOOD_PHOTOS.plates.length]!;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/store/[id]', params: { id: store.id } })}
      accessibilityRole="button"
      accessibilityLabel={[
        store.name,
        percent ? t('carousel.off', { percent }) : null,
        store.is_open ? null : t('browse.closed'),
      ]
        .filter(Boolean)
        .join('. ')}
      testID={`grid-store-${store.id}`}
      style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      <View style={styles.photoWrap}>
        <Image source={photo} style={styles.photo} />
        {percent ? (
          <View style={styles.badge}>
            <Gradient colors={funPalette.gradients[0]} />
            <AppText variant="small" color={palette.white} style={styles.bold}>
              {t('carousel.off', { percent })}
            </AppText>
          </View>
        ) : null}
        {!store.is_open ? (
          <View style={styles.closed}>
            <AppText variant="small" color={palette.white} style={styles.bold}>
              {t('browse.closed')}
            </AppText>
          </View>
        ) : null}
        {store.logo_url ? <Image source={{ uri: store.logo_url }} style={styles.logo} /> : null}
      </View>
      <View style={styles.body}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {store.name}
        </AppText>
        {homeChef ? (
          <AppText variant="small" color={funPalette.tiles[1].fg} numberOfLines={1}>
            {t('home.homeChefBadge')}
          </AppText>
        ) : null}
        <View style={styles.meta}>
          <Ionicons name="star" size={12} color={funPalette.star} />
          <AppText variant="small" muted>
            {store.rating_count ? store.rating_avg.toFixed(1) : t('home.new')}
          </AppText>
          <AppText variant="small" muted numberOfLines={1} style={{ flexShrink: 1 }}>
            · {t('home.minutes', { minutes: store.eta_minutes })}
          </AppText>
        </View>
        {store.delivery_fee !== null ? (
          <View style={styles.meta}>
            <Ionicons name="bicycle" size={13} color={theme.colors.textMuted} />
            <AppText variant="small" muted numberOfLines={1}>
              {formatMoney(store.delivery_fee, currency)}
            </AppText>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.md, gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl },
  header: { gap: theme.spacing.md, marginBottom: theme.spacing.xs },
  column: { gap: theme.spacing.md },
  card: {
    flex: 1,
    maxWidth: '50%',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  photoWrap: { height: 112 },
  photo: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    top: theme.spacing.sm,
    left: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 2,
    borderRadius: theme.radii.pill,
    overflow: 'hidden',
  },
  closed: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    position: 'absolute',
    right: theme.spacing.sm,
    bottom: -16,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: palette.white,
    backgroundColor: palette.white,
  },
  body: { padding: theme.spacing.sm, paddingTop: theme.spacing.md, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bold: { fontWeight: '800' },
});
