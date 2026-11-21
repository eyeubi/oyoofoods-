import { useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  listCategories,
  listStores,
  type StoreCategory,
  type StoreSort,
  type StoreSummary,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  AppText,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  StoreCard,
  useAuth,
  useI18n,
  useT,
} from '@oyoo/ui';
import { CartBar } from '@/components/CartBar';
import { useAppState } from '@/state/app';
import { useFavorites } from '@/state/favorites';
import { dealPercent, useLiveDeals } from '@/state/deals';
import { placeLabel } from '@/i18n/helpers';

const SORTS: Array<{ value: StoreSort; needsLocation?: boolean }> = [
  { value: 'recommended' },
  { value: 'rating' },
  { value: 'distance', needsLocation: true },
  { value: 'delivery_time' },
];

export default function Search() {
  const params = useLocalSearchParams<{
    category?: string;
    sort?: StoreSort;
    open?: string;
    deals?: string;
    favourites?: string;
  }>();
  const { isRTL } = useI18n();
  const { ids: favoriteIds } = useFavorites();
  const { client } = useAuth();
  const deals = useLiveDeals();
  const { deliveryPoint, currency } = useAppState();
  const t = useT();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState<string | null>(params.category ?? null);
  const [sort, setSort] = useState<StoreSort>('recommended');
  const [openOnly, setOpenOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(false);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [results, setResults] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Home quick filters open search with a category, a sort order or "open now".
  useEffect(() => {
    if (params.category) setCategory(params.category);
  }, [params.category]);
  useEffect(() => {
    if (params.sort && SORTS.some((s) => s.value === params.sort)) setSort(params.sort);
  }, [params.sort]);
  useEffect(() => {
    if (params.open === '1') setOpenOnly(true);
  }, [params.open]);
  // The home screen's "Offers" tile and heart open search with these filters on.
  useEffect(() => {
    if (params.deals === '1') setDealsOnly(true);
  }, [params.deals]);
  useEffect(() => {
    if (params.favourites === '1') setFavouritesOnly(true);
  }, [params.favourites]);

  useEffect(() => {
    void listCategories(client).then((r) => r.ok && setCategories(r.data));
  }, [client]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setResults(null);
    setError(null);
    void listStores(client, {
      lat: deliveryPoint?.latitude,
      lng: deliveryPoint?.longitude,
      category,
      query: debounced,
      sort,
      limit: 50,
    }).then((r) => {
      if (cancelled) return;
      if (r.ok) setResults(r.data);
      else setError(r.error);
    });
    return () => {
      cancelled = true;
    };
  }, [
    client,
    deliveryPoint?.latitude,
    deliveryPoint?.longitude,
    category,
    debounced,
    sort,
    attempt,
  ]);

  const shown =
    results?.filter(
      (s) =>
        (!openOnly || s.is_open) &&
        (!dealsOnly || deals.has(s.id)) &&
        (!favouritesOnly || favoriteIds.has(s.id)),
    ) ?? null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.controls}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={theme.colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('search.placeholder')}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={t('search.label')}
            returnKeyType="search"
            autoCorrect={false}
            style={[styles.searchInput, { textAlign: isRTL ? 'right' : 'left' }]}
          />
          {query ? (
            <Ionicons
              name="close-circle"
              size={18}
              color={theme.colors.textMuted}
              onPress={() => setQuery('')}
              accessibilityLabel={t('search.clear')}
            />
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <Chip
            label={t('search.openNow')}
            selected={openOnly}
            onPress={() => setOpenOnly(!openOnly)}
          />
          <Chip
            label={t('search.offers')}
            selected={dealsOnly}
            onPress={() => setDealsOnly(!dealsOnly)}
          />
          <Chip
            label={t('search.favourites')}
            selected={favouritesOnly}
            onPress={() => setFavouritesOnly(!favouritesOnly)}
          />
          {SORTS.filter((s) => !s.needsLocation || deliveryPoint).map((s) => (
            <Chip
              key={s.value}
              label={t(`search.sort.${s.value}`)}
              selected={sort === s.value}
              onPress={() => setSort(s.value)}
            />
          ))}
        </ScrollView>
        {categories.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Chip label={t('search.all')} selected={!category} onPress={() => setCategory(null)} />
            {categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={category === c.slug}
                onPress={() => setCategory(category === c.slug ? null : c.slug)}
              />
            ))}
          </ScrollView>
        ) : null}
      </View>
      {error ? (
        <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !shown ? (
        <LoadingState label={t('search.searching')} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <AppText variant="caption" muted>
              {deliveryPoint
                ? t('search.countAt', { count: shown.length, place: placeLabel(t, deliveryPoint) })
                : t('search.count', { count: shown.length })}
            </AppText>
          }
          ListEmptyComponent={
            <EmptyState title={t('search.noMatches')} message={t('search.noMatchesBody')} />
          }
          renderItem={({ item }) => (
            <StoreCard
              store={item}
              currency={currency}
              dealPercent={dealPercent(deals.get(item.id))}
              onPress={() => router.push({ pathname: '/store/[id]', params: { id: item.id } })}
            />
          )}
        />
      )}
      <CartBar bottomInset={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  controls: { padding: theme.spacing.lg, paddingBottom: theme.spacing.sm, gap: theme.spacing.sm },
  chips: { gap: theme.spacing.sm },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    height: 42,
    paddingHorizontal: theme.spacing.md,
    borderRadius: 21,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  searchInput: { flex: 1, height: 42, fontSize: 15, color: theme.colors.text, paddingVertical: 0 },
  list: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.lg,
    gap: theme.spacing.md,
    flexGrow: 1,
  },
});
