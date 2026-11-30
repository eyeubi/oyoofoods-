import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import {
  listCategories,
  listHomeBanners,
  listItemDeals,
  listStores,
  type HomeBanner,
  type ItemDeal,
  type StoreCategory,
  type StoreDeal,
  type StoreSummary,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SavedCopyNotice,
  StoreCard,
  useAuth,
  useOnReconnect,
  useT,
} from '@oyoo/ui';
import { cacheKeys, readCache, writeCache } from '@/state/cache';
import { dealPercent, useLiveDeals } from '@/state/deals';
import { CartBar } from '@/components/CartBar';
import { HeroCarousel } from '@/components/home/HeroCarousel';
import { PopIn } from '@/components/home/Decor';
import { HomeHero } from '@/components/home/HomeHero';
import { OrderAgainRow } from '@/components/home/OrderAgainRow';
import { PromoPopup } from '@/components/home/PromoPopup';
import {
  HomeFooter,
  RankedCarousel,
  SectionTitle,
  SpotlightCard,
  TipCard,
} from '@/components/home/HomeSections';
import {
  CategoryPhotos,
  DealCards,
  HOME_CHEF_CATEGORY,
  LiveDealBar,
  SHOP_CATEGORIES,
  ServiceTiles,
} from '@/components/home/HomeShop';
import { DiscountRow, HomeChefRow, ItemDealRow, LocationGate } from '@/components/home/HomeMore';
import { useCart } from '@/state/cart';
import { useAppState } from '@/state/app';
import { useFavorites } from '@/state/favorites';
import { placeLabel } from '@/i18n/helpers';

/** A restaurant, or one of the colourful cards that pop up between restaurants. */
type Row =
  | { kind: 'store'; store: StoreSummary }
  | { kind: 'spotlight'; category: StoreCategory; n: number }
  | { kind: 'tip'; tip: 'schedule' | 'chat'; n: number };

/** After every few restaurants, the next extra card (category spotlights with feature tips mixed in). */
const EVERY = 3;

function withExtras(stores: StoreSummary[], categories: StoreCategory[]): Row[] {
  const spot = categories.filter((c) => c.icon && /^https?:\/\//.test(c.icon));
  // A different order each day, so the home screen does not feel the same every visit.
  const day = Math.floor(Date.now() / 86_400_000);
  const rotated = spot.map((_, i) => spot[(i + day) % spot.length]!);
  const extras: Row[] = [];
  rotated.forEach((category, i) => {
    extras.push({ kind: 'spotlight', category, n: i });
    if (i === 0) extras.push({ kind: 'tip', tip: 'chat', n: i });
    if (i === 1) extras.push({ kind: 'tip', tip: 'schedule', n: i });
  });
  const rows: Row[] = [];
  stores.forEach((store, i) => {
    rows.push({ kind: 'store', store });
    if ((i + 1) % EVERY === 0 && i < stores.length - 1) {
      const extra = extras.shift();
      if (extra) rows.push(extra);
    }
  });
  return rows;
}

/** A shop (Oyoo Mart, grocery, health & beauty) rather than a restaurant. */
const isShop = (s: StoreSummary) => s.categories.some((c) => SHOP_CATEGORIES.has(c));
/** When a deal ends, for sorting; deals without an end go last. */
const endsAt = (d: StoreDeal | undefined) => (d?.ends_at ? Date.parse(d.ends_at) : Infinity);

interface HomeData {
  categories: StoreCategory[];
  banners: HomeBanner[];
  stores: StoreSummary[];
  topRated: StoreSummary[];
  homeChefs: StoreSummary[];
  itemDeals?: ItemDeal[];
}

export default function Home() {
  const { client, status } = useAuth();
  const { deliveryPoint, currency, locateMe } = useAppState();
  const t = useT();
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [banners, setBanners] = useState<HomeBanner[]>([]);
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [topRated, setTopRated] = useState<StoreSummary[]>([]);
  const [homeChefs, setHomeChefs] = useState<StoreSummary[]>([]);
  const [itemDeals, setItemDeals] = useState<ItemDeal[]>([]);
  // Set when the customer chooses to look around without a location (e.g. location turned off).
  const [browseAnyway, setBrowseAnyway] = useState(false);
  const { ids: favoriteIds } = useFavorites();
  const deals = useLiveDeals();
  const { itemCount } = useCart();
  // Favourites that deliver to the current location, from the list already loaded.
  const favorites = (stores ?? []).filter((s) => favoriteIds.has(s.id));
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  // When the list on screen is a saved copy because loading failed: the time it was saved.
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const shown = useRef<{ key: string; savedAt: string } | null>(null);

  const lat = deliveryPoint?.latitude ?? null;
  const lng = deliveryPoint?.longitude ?? null;

  const homeKey = cacheKeys.home(lat, lng);
  const load = useCallback(async () => {
    setError(null);
    const apply = (d: HomeData) => {
      setCategories(d.categories);
      setBanners(d.banners);
      setStores(d.stores);
      setTopRated(d.topRated);
      setHomeChefs(d.homeChefs ?? []);
      setItemDeals(d.itemDeals ?? []);
    };
    // First visit to this location: show the saved copy while the latest loads.
    if (shown.current?.key !== homeKey) {
      shown.current = null;
      const saved = await readCache<HomeData>(homeKey);
      if (saved && !shown.current) {
        apply(saved.data);
        shown.current = { key: homeKey, savedAt: saved.savedAt };
      }
    }
    const [cats, all, top, promo, chefs] = await Promise.all([
      listCategories(client),
      listStores(client, { lat, lng, sort: 'recommended', limit: 50 }),
      listStores(client, { lat, lng, sort: 'rating', limit: 10 }),
      listHomeBanners(client),
      listStores(client, { lat, lng, category: HOME_CHEF_CATEGORY, sort: 'rating', limit: 10 }),
    ]);
    if (!all.ok) {
      // Keep what is on screen for this location and say how old it is.
      if (shown.current?.key === homeKey) setSavedAt(shown.current.savedAt);
      else {
        setStores(null);
        setError(all.error);
      }
      return;
    }
    // Dishes on discount at the open restaurants delivering here.
    const items = await listItemDeals(
      client,
      all.data.filter((s) => s.is_open && !isShop(s)).map((s) => s.id),
    );
    const fresh: HomeData = {
      categories: cats.ok ? cats.data : [],
      banners: promo.ok ? promo.data : [],
      stores: all.data,
      topRated: top.ok ? top.data.filter((s) => s.rating_count > 0 && s.is_open && !isShop(s)) : [],
      homeChefs: chefs.ok ? chefs.data : [],
      itemDeals: items.ok ? items.data : [],
    };
    apply(fresh);
    setSavedAt(null);
    shown.current = { key: homeKey, savedAt: new Date().toISOString() };
    void writeCache(homeKey, fresh);
  }, [client, lat, lng, homeKey]);

  useEffect(() => {
    void load();
  }, [load]);
  useOnReconnect(() => void load());

  // Restaurant lists leave out the shops (Oyoo Mart, grocery, health & beauty): they have their own tiles.
  const restaurants = useMemo(() => (stores ?? []).filter((s) => !isShop(s)), [stores]);
  const rows = useMemo(() => withExtras(restaurants, categories), [restaurants, categories]);
  // Open restaurants with a live deal, biggest first. The home screen is about food, so shops
  // (Oyoo Mart, grocery, health & beauty) are left out of the slider, deal rows and deal bar.
  const dealStores = useMemo(
    () =>
      (stores ?? [])
        .filter((s) => s.is_open && deals.has(s.id) && !isShop(s))
        .sort((a, b) => deals.get(b.id)!.percent_bps - deals.get(a.id)!.percent_bps),
    [stores, deals],
  );
  // "Deals today": food deals (no shops) that end soonest. "Discount up to 30%": every deal of 30% or less.
  const todayDeals = useMemo(
    () =>
      dealStores
        .filter((s) => !isShop(s))
        .sort((a, b) => endsAt(deals.get(a.id)) - endsAt(deals.get(b.id))).slice(0, 6),
    [dealStores, deals],
  );
  const discounts = useMemo(
    () => dealStores.filter((s) => deals.get(s.id)!.percent_bps <= 3000 && !isShop(s)),
    [dealStores, deals],
  );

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

  if (!deliveryPoint && !browseAnyway) {
    return (
      <LocationGate
        signedIn={status === 'signedIn'}
        locating={locating}
        notice={locationNotice}
        onLocate={() => void onLocate()}
        onBrowse={() => setBrowseAnyway(true)}
      />
    );
  }
  if (error && !stores) return <ErrorState message={error} onRetry={load} />;
  if (!stores) return <LoadingState label={t('home.finding')} />;

  const openStore = (id: string) => router.push({ pathname: '/store/[id]', params: { id } });
  const storesById = new Map((stores ?? []).map((s) => [s.id, s]));

  return (
    <View style={styles.fill}>
      <FlatList
        data={rows}
        keyExtractor={(r) =>
          r.kind === 'store'
            ? r.store.id
            : `${r.kind}-${r.n}-${r.kind === 'tip' ? r.tip : r.category.id}`
        }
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
            <HomeHero
              locationLabel={deliveryPoint ? placeLabel(t, deliveryPoint) : t('home.setLocation')}
              onLocationPress={onLocationPress}
              signedIn={status === 'signedIn'}
              slider={
                <HeroCarousel banners={banners} dealStores={dealStores} deals={deals} onBrand />
              }
            />

            {/* White sheet rising over the orange header, with the four main products. */}
            <View style={styles.sheet}>
              <ServiceTiles selected="food" />
            </View>
            <OrderAgainRow />
            {savedAt ? (
              <View style={styles.pad}>
                <SavedCopyNotice savedAt={savedAt} />
              </View>
            ) : null}

            {categories.length ? (
              <PopIn delay={220} style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle icon="fast-food" tone={0} title={t('home.categories')} />
                </View>
                <CategoryPhotos categories={categories} />
              </PopIn>
            ) : null}

            {todayDeals.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle
                    icon="pricetag"
                    tone={4}
                    title={t('home.deals')}
                    subtitle={t('home.dealsSub')}
                  />
                </View>
                <DealCards stores={todayDeals} deals={deals} currency={currency} />
              </View>
            ) : null}

            {itemDeals.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle
                    icon="flame"
                    tone={5}
                    title={t('home.itemDealsTitle')}
                    subtitle={t('home.itemDealsSub')}
                  />
                </View>
                <ItemDealRow items={itemDeals} stores={storesById} currency={currency} />
              </View>
            ) : null}

            {discounts.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle
                    icon="flash"
                    tone={0}
                    title={t('home.discountTitle')}
                    subtitle={t('home.discountSub')}
                  />
                </View>
                <DiscountRow stores={discounts} deals={deals} currency={currency} />
              </View>
            ) : null}

            {topRated.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle
                    icon="trophy"
                    tone={1}
                    title={t('home.topRated')}
                    subtitle={t('home.topRatedSub')}
                  />
                </View>
                <RankedCarousel stores={topRated} currency={currency} deals={deals} />
              </View>
            ) : null}

            {homeChefs.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle
                    icon="home"
                    tone={6}
                    title={t('home.homeChefTitle')}
                    subtitle={t('home.homeChefSub')}
                  />
                </View>
                <HomeChefRow stores={homeChefs} />
              </View>
            ) : null}

            {favorites.length ? (
              <View style={styles.section}>
                <View style={styles.pad}>
                  <SectionTitle icon="heart" tone={5} title={t('home.favourites')} />
                </View>
                <RankedCarousel stores={favorites} currency={currency} deals={deals} />
              </View>
            ) : null}

            {restaurants.length ? (
              <View style={styles.pad}>
                <SectionTitle
                  icon="restaurant"
                  tone={3}
                  title={deliveryPoint ? t('home.nearYou') : t('home.all')}
                  subtitle={t('home.restaurantCount', { count: restaurants.length })}
                />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.pad}>
            <EmptyState
              title={deliveryPoint ? t('home.noneHere') : t('home.none')}
              message={deliveryPoint ? t('home.noneHereBody') : t('home.noneBody')}
            />
          </View>
        }
        ListFooterComponent={restaurants.length ? <HomeFooter /> : undefined}
        renderItem={({ item, index }) => (
          // Cards pop in as they first appear; the first few one after another.
          <PopIn delay={Math.min(index, 4) * 70} style={styles.pad}>
            {item.kind === 'store' ? (
              <StoreCard
                store={item.store}
                currency={currency}
                dealPercent={dealPercent(deals.get(item.store.id))}
                onPress={() => openStore(item.store.id)}
              />
            ) : item.kind === 'spotlight' ? (
              <SpotlightCard category={item.category} index={item.n} />
            ) : (
              <TipCard kind={item.tip} index={item.n} />
            )}
          </PopIn>
        )}
      />
      <CartBar bottomInset={false} />
      {itemCount === 0 ? <LiveDealBar stores={dealStores} deals={deals} /> : null}
      <PromoPopup banners={banners} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { gap: theme.spacing.lg, flexGrow: 1 },
  header: { gap: theme.spacing.xl },
  sheet: {
    marginTop: -28 - theme.spacing.xl,
    paddingHorizontal: theme.spacing.md,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.xs,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: theme.colors.background,
  },
  pad: { paddingHorizontal: theme.spacing.lg },
  section: { gap: theme.spacing.md },
});
