import { FlatList, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, EmptyState, QuantityStepper, useAuth, useT } from '@oyoo/ui';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';

export default function CartScreen() {
  const { lines, store, estimatedSubtotal, setQuantity, clear } = useCart();
  const { currency } = useAppState();
  const { status } = useAuth();
  const t = useT();
  // Set by "Order again" when some dishes of the old order are not available today.
  const { skipped } = useLocalSearchParams<{ skipped?: string }>();

  if (!lines.length) {
    return (
      <View style={styles.fill}>
        <EmptyState
          title={t('cart.empty')}
          message={t('cart.emptyBody')}
          actionLabel={t('cart.browse')}
          onAction={() => router.navigate('/(tabs)')}
        />
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <FlatList
        data={lines}
        keyExtractor={(l) => l.key}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={{ gap: theme.spacing.xs }}>
            <AppText variant="h2">{store?.name}</AppText>
            {Number(skipped) > 0 ? (
              <Alert tone="info" message={t('reorder.skipped', { count: Number(skipped) })} />
            ) : null}
            <Button
              title={t('cart.addMore')}
              variant="ghost"
              fullWidth={false}
              onPress={() =>
                store && router.push({ pathname: '/store/[id]', params: { id: store.id } })
              }
            />
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.line}>
            <View style={{ flex: 1, gap: theme.spacing.xxs }}>
              <AppText variant="bodyStrong">{item.productName}</AppText>
              {item.variantName ? (
                <AppText variant="caption" muted>
                  {item.variantName}
                </AppText>
              ) : null}
              {item.addonNames.length ? (
                <AppText variant="caption" muted>
                  {item.addonNames.join(', ')}
                </AppText>
              ) : null}
              {item.notes ? (
                <AppText variant="caption" muted>
                  “{item.notes}”
                </AppText>
              ) : null}
              <AppText variant="bodyStrong">
                {formatMoney(item.unitPrice * item.quantity, currency)}
              </AppText>
            </View>
            <View style={{ alignItems: 'flex-end', gap: theme.spacing.xs }}>
              <QuantityStepper
                value={item.quantity}
                min={0}
                onChange={(q) => setQuantity(item.key, q)}
                label={t('cart.lineQuantity', { name: item.productName })}
              />
            </View>
          </View>
        )}
        ListFooterComponent={
          <View style={styles.footer}>
            <View style={styles.total}>
              <AppText variant="bodyStrong">{t('cart.subtotal')}</AppText>
              <AppText variant="bodyStrong">{formatMoney(estimatedSubtotal, currency)}</AppText>
            </View>
            <AppText variant="small" muted>
              {t('cart.feesNote')}
            </AppText>
            <Button
              title={status === 'signedIn' ? t('cart.goCheckout') : t('cart.signInCheckout')}
              onPress={() => router.push(status === 'signedIn' ? '/checkout' : '/sign-in')}
            />
            <Button title={t('cart.clear')} variant="ghost" onPress={clear} />
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  list: { padding: theme.spacing.lg, gap: theme.spacing.md },
  line: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
  },
  footer: { gap: theme.spacing.md, marginTop: theme.spacing.md },
  total: { flexDirection: 'row', justifyContent: 'space-between' },
});
