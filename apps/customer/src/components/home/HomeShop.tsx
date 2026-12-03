import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { StoreCategory } from '@oyoo/api-client';
import { funPalette, palette, theme } from '@oyoo/theme';
import { AppText, FOOD_PHOTOS, useT } from '@oyoo/ui';
import { PopIn } from './Decor';
import { ServiceIcon, type ServiceKind } from './ServiceIcons';

const isImage = (icon: string | null) => !!icon && /^https?:\/\//.test(icon);

/** Category slugs of the main products on the home screen (opened by the four big tiles). */
export const MART_CATEGORY = 'oyoo-mart';
export const GROCERY_CATEGORY = 'grocery';
export const HEALTH_CATEGORY = 'health-beauty';
export const HOME_CHEF_CATEGORY = 'home-chef';
/** Shops rather than restaurants: kept out of the food mood row and the restaurant lists. */
export const SHOP_CATEGORIES = new Set([MART_CATEGORY, GROCERY_CATEGORY, HEALTH_CATEGORY]);

/** The category each main product lists (Food lists every restaurant, so none). */
export const SERVICE_CATEGORY: Record<ServiceKind, string | null> = {
  food: null,
  mart: MART_CATEGORY,
  grocery: GROCERY_CATEGORY,
  health: HEALTH_CATEGORY,
};

const TILE_TINT: Record<ServiceKind, string> = {
  food: '#FFF1E6',
  mart: '#FFE6D5',
  grocery: '#EAF7E6',
  health: '#FDEBF1',
};

/**
 * The four main products of the app, side by side: Food, Oyoo Mart, Grocery and Health & Beauty.
 * The one being shown is highlighted (Food on the home screen). A tap opens that product's shops
 * in a grid, or calls onSelect when the screen handles it itself.
 */
export function ServiceTiles({
  selected,
  onSelect,
}: {
  selected?: ServiceKind;
  onSelect?: (kind: ServiceKind) => void;
}) {
  const t = useT();
  const tiles: Array<{ key: ServiceKind; label: string; sub: string }> = [
    { key: 'food', label: t('home.svc.food'), sub: t('home.svc.foodSub') },
    { key: 'mart', label: t('home.svc.mart'), sub: t('home.svc.martSub') },
    { key: 'grocery', label: t('home.svc.grocery'), sub: t('home.svc.grocerySub') },
    { key: 'health', label: t('home.svc.health'), sub: t('home.svc.healthSub') },
  ];
  const open = (kind: ServiceKind) =>
    onSelect ? onSelect(kind) : router.push({ pathname: '/browse/[kind]', params: { kind } });
  return (
    <View style={styles.services}>
      {tiles.map((tile, i) => {
        const on = tile.key === selected;
        return (
          <PopIn key={tile.key} delay={80 + i * 70} style={{ flex: 1 }}>
            <Pressable
              onPress={() => open(tile.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${tile.label}. ${tile.sub}`}
              testID={`service-${tile.key}`}
              style={({ pressed }) => [styles.tile, pressed && { transform: [{ scale: 0.95 }] }]}
            >
              <View
                style={[
                  styles.tileCard,
                  { backgroundColor: on ? palette.white : TILE_TINT[tile.key] },
                  on && styles.tileCardOn,
                ]}
              >
                <View style={styles.tileGlow} />
                <ServiceIcon kind={tile.key} size={50} />
              </View>
              <AppText
                variant="small"
                center
                numberOfLines={2}
                style={[styles.tileLabel, on && styles.tileLabelOn]}
                color={on ? theme.colors.primaryPressed : theme.colors.text}
              >
                {tile.label}
              </AppText>
              <View style={[styles.tileDot, on && styles.tileDotOn]} />
            </Pressable>
          </PopIn>
        );
      })}
    </View>
  );
}

/** Food categories as round photos in a row, like a menu of moods. */
export function CategoryPhotos({ categories }: { categories: StoreCategory[] }) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.catRow}
    >
      {categories
        // Food moods only: shops and home chefs have their own places on the home screen.
        .filter((c) => !SHOP_CATEGORIES.has(c.slug) && c.slug !== HOME_CHEF_CATEGORY)
        .map((c, i) => {
          const photo =
            FOOD_PHOTOS.categories[c.slug] ?? (isImage(c.icon) ? { uri: c.icon! } : null);
          const tone = funPalette.tiles[i % funPalette.tiles.length]!;
          return (
            <Pressable
              key={c.id}
              onPress={() => router.push({ pathname: '/search', params: { category: c.slug } })}
              accessibilityRole="button"
              accessibilityLabel={t('home.categoryA11y', { name: c.name })}
              style={({ pressed }) => [styles.cat, pressed && { transform: [{ scale: 0.93 }] }]}
            >
              <View style={[styles.catCircle, { backgroundColor: tone.bg }]}>
                {photo ? (
                  <Image source={photo} style={styles.catPhoto} />
                ) : (
                  <AppText variant="h2" color={tone.fg}>
                    {c.name.charAt(0)}
                  </AppText>
                )}
              </View>
              <AppText variant="small" center numberOfLines={1} style={styles.catLabel}>
                {c.name}
              </AppText>
            </Pressable>
          );
        })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  services: { flexDirection: 'row', gap: theme.spacing.sm },
  tile: { flex: 1, alignItems: 'center', gap: 6 },
  tileCard: {
    alignSelf: 'stretch',
    height: 76,
    borderRadius: 22,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tileCardOn: {
    borderColor: palette.brand,
    shadowColor: palette.brand,
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  tileGlow: {
    position: 'absolute',
    width: 70,
    height: 70,
    borderRadius: 35,
    right: -26,
    top: -30,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  tileLabel: { fontWeight: '600', fontSize: 12.5, lineHeight: 16 },
  tileLabelOn: { fontWeight: '800' },
  tileDot: { width: 18, height: 4, borderRadius: 2, backgroundColor: 'transparent', marginTop: -2 },
  tileDotOn: { backgroundColor: palette.brand },
  catRow: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md },
  cat: { width: 74, alignItems: 'center', gap: theme.spacing.xs },
  catCircle: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  catPhoto: { width: 70, height: 70 },
  catLabel: { width: 74 },
});
