import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  listCategories,
  listStores,
  type StoreCategory,
  type StoreSummary,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  StoreCard,
  NotificationBell,
  useAuth,
  useT,
} from '@oyoo/ui';
import { CartBar } from '@/components/CartBar';
import { CategoryTile } from '@/components/CategoryTile';
import { HomeBanners } from '@/components/HomeBanners';
import { useAppState } from '@/state/app';
import { useFavorites } from '@/state/favorites';
import { placeLabel } from '@/i18n/helpers';

export default function Home() {
  const { client, status } = useAuth();
  const { deliveryPoint, currency, locateMe } = useAppState();
  const t = useT();
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [topRated, setTopRated] = useState<StoreSummary[]>([]);
  const { ids: favoriteIds } = useFavorites();
  // Favourites that deliver to the current location, from the list already loaded.
  const favorites = (stores ?? []).filter((s) => favoriteIds.has(s.id));
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  const lat = deliveryPoint?.latitude ?? null;
  const lng = deliveryPoint?.longitude ?? null;

  const load = useCallback(async () => {
    setError(null);
    const [cats, all, top] = await Promise.all([
      listCategories(client),
      listStores(client, { lat, lng, sort: 'recommended', limit: 50 }),
      listStores(client, { lat, lng, sort: 'rating', limit: 10 }),
    ]);
    if (cats.ok) setCategories(cats.data);
    if (!all.ok) {
      setError(all.error);
      return;
    }
    setStores(all.data);
    setTopRated(top.ok ? top.data.filter((s) => s.rating_count > 0 && s.is_open) : []);
  }, [client, lat, lng]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onLocate() {
    setLocating(true);
    setLocationNotice(null);
    const r = await locateMe();
    setLocating(false);
    if (!r.ok) {
      setLocationNotice(
        r.reason === 'denied' ? t('home.locationDenied') : t('home.locationFailed'),
      );
    }
  }

  const onLocationPress = () =>
    status === 'signedIn' ? router.push('/addresses') : void onLocate();

  if (error && !stores) return <ErrorState message={error} onRetry={load} />;
  if (!stores) return <LoadingState label={t('home.finding')} />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FlatList
        data={stores}
        keyExtractor={(s) => s.id}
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
            <Pressable
              onPress={onLocationPress}
              accessibilityRole="button"
              accessibilityLabel={t('home.deliveringTo', {
                place: deliveryPoint ? placeLabel(t, deliveryPoint) : t('home.noLocation'),
              })}
              style={styles.location}
            >
              <Ionicons name="location" size={20} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <AppText variant="small" muted>
                  {t('home.deliverTo')}
                </AppText>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {deliveryPoint ? placeLabel(t, deliveryPoint) : t('home.setLocation')}
                </AppText>
              </View>
              <Ionicons name="chevron-down" size={18} color={theme.colors.textMuted} />
            </Pressable>
            {status === 'signedIn' ? (
              <View style={styles.bell}>
                <NotificationBell app="customer" onPress={() => router.push('/notifications')} />
              </View>
            ) : null}

            <Pressable
              onPress={() => router.push('/search')}
              accessibilityRole="search"
              accessibilityLabel={t('home.searchLabel')}
              style={styles.search}
            >
              <Ionicons name="search" size={18} color={theme.colors.textMuted} />
              <AppText muted>{t('home.searchPlaceholder')}</AppText>
            </Pressable>

            {!deliveryPoint ? (
              <Card>
                <AppText variant="bodyStrong">{t('home.whereTitle')}</AppText>
                <AppText variant="caption" muted>
                  {t('home.whereBody')}
                </AppText>
                {locationNotice ? <Alert tone="warning" message={locationNotice} /> : null}
                <Button title={t('home.useLocation')} onPress={onLocate} loading={locating} />
                {status === 'signedIn' ? (
                  <Button
                    title={t('home.addAddress')}
                    variant="secondary"
                    onPress={() => router.push('/addresses/new')}
                  />
                ) : null}
              </Card>
            ) : null}

            {categories.length ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {categories.map((c) => (
                  <CategoryTile
                    key={c.id}
                    category={c}
                    onPress={() =>
                      router.push({ pathname: '/search', params: { category: c.slug } })
                    }
                  />
                ))}
              </ScrollView>
            ) : null}

            <HomeBanners />

            {favorites.length ? (
              <View style={{ gap: theme.spacing.sm }}>
                <AppText variant="h3">{t('home.favourites')}</AppText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carousel}
                >
                  {favorites.map((s) => (
                    <View key={s.id} style={styles.carouselItem}>
                      <StoreCard
                        store={s}
                        currency={currency}
                        onPress={() =>
                          router.push({ pathname: '/store/[id]', params: { id: s.id } })
                        }
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {topRated.length ? (
              <View style={{ gap: theme.spacing.sm }}>
                <AppText variant="h3">{t('home.topRated')}</AppText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carousel}
                >
                  {topRated.map((s) => (
                    <View key={s.id} style={styles.carouselItem}>
                      <StoreCard
                        store={s}
                        currency={currency}
                        onPress={() =>
                          router.push({ pathname: '/store/[id]', params: { id: s.id } })
                        }
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {stores.length ? (
              <AppText variant="h3">{deliveryPoint ? t('home.nearYou') : t('home.all')}</AppText>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            title={deliveryPoint ? t('home.noneHere') : t('home.none')}
            message={deliveryPoint ? t('home.noneHereBody') : t('home.noneBody')}
          />
        }
        renderItem={({ item }) => (
          <StoreCard
            store={item}
            currency={currency}
            onPress={() => router.push({ pathname: '/store/[id]', params: { id: item.id } })}
          />
        )}
      />
      <CartBar bottomInset={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md, flexGrow: 1 },
  header: { gap: theme.spacing.lg, marginBottom: theme.spacing.xs },
  bell: { position: 'absolute', right: 0, top: 0 },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.minTouchTarget,
    // Room for the notification bell on the right.
    marginRight: 56,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.minTouchTarget + 4,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  chips: { gap: theme.spacing.sm },
  carousel: { gap: theme.spacing.md },
  carouselItem: { width: 260 },
});
