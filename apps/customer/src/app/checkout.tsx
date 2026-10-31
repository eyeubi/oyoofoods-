import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { placeOrder, quoteOrder, type Quote } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  EmptyState,
  LoadingState,
  TextField,
  useAuth,
} from '@oyoo/ui';
import { DeliveryTimePicker } from '@/components/DeliveryTimePicker';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { payOnline } from '@/lib/payments';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';

export default function Checkout() {
  const { client } = useAuth();
  const { addresses, deliveryPoint, selectAddress, settings } = useAppState();
  const cart = useCart();
  const [addressId, setAddressId] = useState<string | null>(
    deliveryPoint?.addressId ?? addresses[0]?.id ?? null,
  );
  const [instructions, setInstructions] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [method, setMethod] = useState<'cash' | 'online'>('cash');
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  // One key per checkout session: retries after a network failure cannot create a second order.
  const idempotencyKey = useRef(Crypto.randomUUID());

  useEffect(() => {
    if (!addressId && addresses[0]) setAddressId(deliveryPoint?.addressId ?? addresses[0].id);
  }, [addresses, addressId, deliveryPoint?.addressId]);

  const itemsSignature = JSON.stringify(cart.toCheckoutItems());
  useEffect(() => {
    if (!cart.store || !addressId || !cart.lines.length) return;
    let cancelled = false;
    setQuoting(true);
    setQuoteError(null);
    void quoteOrder(client, {
      storeId: cart.store.id,
      addressId,
      items: cart.toCheckoutItems(),
      promoCode: promo,
      scheduledFor,
    }).then((r) => {
      if (cancelled) return;
      setQuoting(false);
      if (r.ok) setQuote(r.data);
      else setQuoteError(r.error);
    });
    return () => {
      cancelled = true;
    };
    // itemsSignature captures cart contents, so the quote refreshes whenever the cart changes.
  }, [client, cart.store?.id, addressId, promo, itemsSignature, scheduledFor]);

  if (!cart.lines.length || !cart.store) {
    return (
      <EmptyState
        title="Your cart is empty"
        actionLabel="Browse restaurants"
        onAction={() => router.navigate('/(tabs)')}
      />
    );
  }

  const promoError = quote?.errors.find((e) => e.code.startsWith('promo'));
  const otherErrors = quote?.errors.filter((e) => !e.code.startsWith('promo')) ?? [];

  async function submit() {
    if (!cart.store || !addressId || !quote?.ok) return;
    setPlacing(true);
    setPlaceError(null);
    const r = await placeOrder(client, {
      storeId: cart.store.id,
      addressId,
      items: cart.toCheckoutItems(),
      paymentMethod: method,
      idempotencyKey: idempotencyKey.current,
      promoCode: promo,
      deliveryInstructions: instructions,
      scheduledFor,
    });
    if (!r.ok) {
      setPlacing(false);
      setPlaceError(r.error);
      return;
    }
    cart.clear();
    if (r.data.payment_method !== 'online') {
      setPlacing(false);
      router.replace({ pathname: '/orders/[id]', params: { id: r.data.order_id, placed: '1' } });
      return;
    }
    // The order exists (awaiting payment); open the payment page, then show the order either way.
    const paid = await payOnline(client, r.data.order_id);
    setPlacing(false);
    router.replace({
      pathname: '/orders/[id]',
      params: { id: r.data.order_id, payment: paid.ok ? paid.outcome : 'dismissed' },
    });
  }

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Card>
          <AppText variant="h3">Deliver to</AppText>
          {addresses.length === 0 ? (
            <AppText muted>Add a delivery address to continue.</AppText>
          ) : (
            addresses.map((a) => (
              <Pressable
                key={a.id}
                onPress={() => {
                  setAddressId(a.id);
                  selectAddress(a.id);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: addressId === a.id }}
                style={styles.radioRow}
              >
                <Ionicons
                  name={addressId === a.id ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={addressId === a.id ? theme.colors.primary : theme.colors.textMuted}
                />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong">{a.label}</AppText>
                  <AppText variant="caption" muted>
                    {[a.line1, a.line2, a.city].filter(Boolean).join(', ')}
                  </AppText>
                </View>
              </Pressable>
            ))
          )}
          <Button
            title="Add new address"
            variant="secondary"
            onPress={() => router.push('/addresses/new')}
          />
          <TextField
            label="Instructions for the rider (optional)"
            value={instructions}
            onChangeText={setInstructions}
            maxLength={500}
            placeholder="Gate code, floor, landmark…"
            multiline
          />
        </Card>

        <Card>
          <AppText variant="h3">Delivery time</AppText>
          <DeliveryTimePicker
            storeId={cart.store.id}
            value={scheduledFor}
            onChange={setScheduledFor}
          />
        </Card>

        <Card>
          <AppText variant="h3">Promo code</AppText>
          <View style={styles.promoRow}>
            <View style={{ flex: 1 }}>
              <TextField
                label="Code"
                value={promoInput}
                onChangeText={setPromoInput}
                autoCapitalize="characters"
                autoCorrect={false}
                error={promo && promoError ? promoError.message : null}
              />
            </View>
            <Button
              title={promo ? 'Remove' : 'Apply'}
              variant="secondary"
              fullWidth={false}
              style={{ marginTop: 22 }}
              onPress={() => {
                if (promo) {
                  setPromo(null);
                  setPromoInput('');
                } else if (promoInput.trim()) setPromo(promoInput.trim().toUpperCase());
              }}
            />
          </View>
          {promo && quote && !promoError && quote.discount > 0 ? (
            <Alert
              tone="success"
              message={`${promo} applied: −${formatMoney(quote.discount, quote.currency)}`}
            />
          ) : null}
        </Card>

        <Card>
          <AppText variant="h3">Payment</AppText>
          <PaymentOption
            selected={method === 'cash'}
            onPress={() => setMethod('cash')}
            title="Cash on delivery"
            detail="Pay the rider when your order arrives."
          />
          {settings?.online_payments_enabled ? (
            <PaymentOption
              selected={method === 'online'}
              onPress={() => setMethod('online')}
              title="Card or wallet"
              detail="Pay securely with Safepay (cards, JazzCash, Easypaisa)."
            />
          ) : (
            <AppText variant="small" muted>
              Card and wallet payments are not available yet.
            </AppText>
          )}
        </Card>

        <Card>
          <AppText variant="h3">Order summary · {cart.store.name}</AppText>
          {!addressId ? (
            <AppText muted>Choose an address to see delivery fee and total.</AppText>
          ) : quoting && !quote ? (
            <LoadingState label="Calculating total…" />
          ) : quoteError ? (
            <Alert message={quoteError} />
          ) : quote ? (
            <>
              {quote.items.map((l, i) => (
                <View key={`${l.product_id}-${i}`} style={styles.summaryLine}>
                  <AppText style={{ flex: 1 }}>
                    {l.quantity}× {l.product_name}
                    {l.variant_name ? ` (${l.variant_name})` : ''}
                  </AppText>
                  <AppText>{formatMoney(l.line_total, quote.currency)}</AppText>
                </View>
              ))}
              <PriceBreakdown
                currency={quote.currency}
                value={{
                  subtotal: quote.subtotal,
                  discount: quote.discount,
                  deliveryFee: quote.delivery_fee,
                  serviceFee: quote.service_fee,
                  tax: quote.tax,
                  total: quote.total,
                }}
              />
              <AppText variant="small" muted>
                {scheduledFor
                  ? `Scheduled for ${new Date(scheduledFor).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`
                  : `Estimated delivery in about ${quote.estimated_minutes} minutes.`}
              </AppText>
              {otherErrors.map((e) => (
                <Alert key={`${e.code}-${e.item ?? ''}`} message={e.message} />
              ))}
            </>
          ) : null}
        </Card>
        {placeError ? <Alert message={placeError} /> : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button
          title={
            quote?.ok
              ? `${method === 'online' ? 'Pay' : scheduledFor ? 'Schedule order' : 'Place order'} · ${formatMoney(quote.total, quote.currency)}`
              : 'Place order'
          }
          onPress={submit}
          loading={placing}
          disabled={!quote?.ok || quoting || !addressId}
          testID="place-order"
        />
      </View>
    </View>
  );
}

function PaymentOption({
  selected,
  onPress,
  title,
  detail,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  detail: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={styles.radioRow}
    >
      <Ionicons
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={22}
        color={selected ? theme.colors.primary : theme.colors.textMuted}
      />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" muted>
          {detail}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.lg },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: theme.minTouchTarget,
  },
  promoRow: { flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' },
  summaryLine: { flexDirection: 'row', gap: theme.spacing.sm },
  footer: {
    padding: theme.spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
});
