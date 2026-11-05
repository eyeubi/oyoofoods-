import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { StoreCategory } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText, Chip } from '@oyoo/ui';

/**
 * Home-screen category: an image tile when the category has an image URL as its icon, otherwise
 * a plain chip (older categories store an icon keyword instead).
 */
export function CategoryTile({
  category,
  onPress,
}: {
  category: StoreCategory;
  onPress: () => void;
}) {
  const image = category.icon && /^https?:\/\//.test(category.icon) ? category.icon : null;
  if (!image) return <Chip label={category.name} onPress={onPress} />;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={category.name}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.imageWrap}>
        <Image source={image} style={styles.image} contentFit="contain" transition={150} />
      </View>
      <AppText variant="small" center numberOfLines={1} style={styles.label}>
        {category.name}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { width: 76, alignItems: 'center', gap: theme.spacing.xs },
  imageWrap: {
    width: 68,
    height: 68,
    borderRadius: theme.radii.lg,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: 48, height: 48 },
  label: { fontWeight: theme.fontWeights.semibold },
});
