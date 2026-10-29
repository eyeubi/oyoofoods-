import { useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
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
  TextField,
  useAuth,
} from '@oyoo/ui';
import { CartBar } from '@/components/CartBar';
import { useAppState } from '@/state/app';

const SORTS: Array<{ value: StoreSort; label: string; needsLocation?: boolean }> = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'rating', label: 'Top rated' },
  { value: 'distance', label: 'Nearest', needsLocation: true },
  { value: 'delivery_time', label: 'Fastest' },
];

export default function Search() {
  const params = useLocalSearchParams<{ category?: string }>();
  const { client } = useAuth();
  const { deliveryPoint, currency } = useAppState();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState<string | null>(params.category ?? null);
  const [sort, setSort] = useState<StoreSort>('recommended');
  const [openOnly, setOpenOnly] = useState(false);
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [results, setResults] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (params.category) setCategory(params.category);
  }, [params.category]);

  useEffect(() => {
    void listCategories(client).then((r) => r.ok && setCategories(r.data));
  }, [client]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 300);
    return () => clearTimeout(t);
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

  const shown = results?.filter((s) => !openOnly || s.is_open) ?? null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.controls}>
        <TextField
          label="Search"
          value={query}
          onChangeText={setQuery}
          placeholder="Restaurants or dishes"
          returnKeyType="search"
          autoCorrect={false}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <Chip label="Open now" selected={openOnly} onPress={() => setOpenOnly(!openOnly)} />
          {SORTS.filter((s) => !s.needsLocation || deliveryPoint).map((s) => (
            <Chip
              key={s.value}
              label={s.label}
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
            <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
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
        <LoadingState label="Searching…" />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(s) => s.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <AppText variant="caption" muted>
              {shown.length} {shown.length === 1 ? 'restaurant' : 'restaurants'}
              {deliveryPoint ? ` delivering to ${deliveryPoint.label}` : ''}
            </AppText>
          }
          ListEmptyComponent={
            <EmptyState
              title="No matches"
              message="Try a different dish, restaurant or category."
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
      )}
      <CartBar bottomInset={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.background },
  controls: { padding: theme.spacing.lg, paddingBottom: theme.spacing.sm, gap: theme.spacing.sm },
  chips: { gap: theme.spacing.sm },
  list: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.lg,
    gap: theme.spacing.md,
    flexGrow: 1,
  },
});
