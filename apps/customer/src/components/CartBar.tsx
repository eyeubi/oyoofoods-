import { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet } from 'react-native';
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
  // Slides up when the first item goes in, and gives a small bounce each time the count changes.
  const enter = useRef(new Animated.Value(0)).current;
  const bump = useRef(new Animated.Value(1)).current;
  const shown = itemCount > 0;
  useEffect(() => {
    Animated.spring(enter, {
      toValue: shown ? 1 : 0,
      friction: 7,
      tension: 80,
      useNativeDriver: native,
    }).start();
  }, [shown, enter]);
  useEffect(() => {
    if (!itemCount) return;
    bump.setValue(1.12);
    Animated.spring(bump, {
      toValue: 1,
      friction: 4,
      tension: 160,
      useNativeDriver: native,
    }).start();
  }, [itemCount, bump]);
  if (!shown) return null;
  return (
    <Animated.View
      style={[
        styles.wrap,
        { paddingBottom: (bottomInset ? insets.bottom : 0) + theme.spacing.sm },
        {
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) },
          ],
        },
      ]}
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
        <Animated.View style={[styles.count, { transform: [{ scale: bump }] }]}>
          <AppText variant="bodyStrong" color={theme.colors.primaryPressed}>
            {itemCount}
          </AppText>
        </Animated.View>
        <AppText variant="bodyStrong" color={theme.colors.onPrimary} style={styles.label}>
          {t('cartBar.view')}
        </AppText>
        <AppText variant="bodyStrong" color={theme.colors.onPrimary}>
          {formatMoney(estimatedSubtotal, currency)}
        </AppText>
      </Pressable>
    </Animated.View>
  );
}

const native = Platform.OS !== 'web';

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
