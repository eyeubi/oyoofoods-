import { FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, Button, EmptyState, QuantityStepper, useAuth } from '@oyoo/ui';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';

export default function CartScreen() {
  const { lines, store, estimatedSubtotal, setQuantity, clear } = useCart();
  const { currency } = useAppState();
  const { status } = useAuth();

  if (!lines.length) {
    return (
      <View style={styles.fill}>
        <EmptyState
          title="Your cart is empty"
          message="Add dishes from a restaurant to get started."
          actionLabel="Browse restaurants"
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
            <Button
              title="Add more items"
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
                label={`${item.productName} quantity`}
              />
            </View>
          </View>
        )}
        ListFooterComponent={
          <View style={styles.footer}>
            <View style={styles.total}>
              <AppText variant="bodyStrong">Estimated subtotal</AppText>
              <AppText variant="bodyStrong">{formatMoney(estimatedSubtotal, currency)}</AppText>
            </View>
            <AppText variant="small" muted>
              Delivery fee, service fee, tax and any discount are calculated at checkout.
            </AppText>
            <Button
              title={status === 'signedIn' ? 'Go to checkout' : 'Sign in to check out'}
              onPress={() => router.push(status === 'signedIn' ? '/checkout' : '/sign-in')}
            />
            <Button title="Clear cart" variant="ghost" onPress={clear} />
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
