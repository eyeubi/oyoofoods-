import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, useT } from '@oyoo/ui';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';

/** Floating "View cart" bar; renders nothing when the cart is empty. */
export function CartBar({ bottomInset = true }: { bottomInset?: boolean }) {
  const { itemCount, estimatedSubtotal, store } = useCart();
  const { currency } = useAppState();
  const insets = useSafeAreaInsets();
  const t = useT();
  if (itemCount === 0) return null;
  return (
    <View
      style={[styles.wrap, { paddingBottom: (bottomInset ? insets.bottom : 0) + theme.spacing.sm }]}
    >
      <Pressable
        onPress={() => router.push('/cart')}
        accessibilityRole="button"
        accessibilityLabel={t('cartBar.label', {
          count: itemCount,
          store: store?.name ?? t('orders.restaurant'),
        })}
        style={({ pressed }) => [
          styles.bar,
          pressed && { backgroundColor: theme.colors.primaryPressed },
        ]}
      >
        <View style={styles.count}>
          <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
            {itemCount}
          </AppText>
        </View>
        <AppText variant="bodyStrong" color={theme.colors.onPrimary} style={styles.label}>
          {t('cartBar.view')}
        </AppText>
        <AppText variant="bodyStrong" color={theme.colors.onPrimary}>
          {formatMoney(estimatedSubtotal, currency)}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
    backgroundColor: 'transparent',
  },
  bar: {
    minHeight: 52,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.md,
  },
  count: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.xs,
  },
  label: { flex: 1 },
});
