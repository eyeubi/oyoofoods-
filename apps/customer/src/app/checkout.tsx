import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { isConnectionError, placeOrder, quoteOrder, type Quote } from '@oyoo/api-client';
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
  useT,
} from '@oyoo/ui';
import { DeliveryTimePicker } from '@/components/DeliveryTimePicker';
import { TipPicker } from '@/components/TipPicker';
import { PriceBreakdown } from '@/components/PriceBreakdown';
import { payOnline } from '@/lib/payments';
import { useAppState } from '@/state/app';
import { useCart } from '@/state/cart';
import { readJson, writeJson } from '@/state/storage';
import { addressLabel } from '@/i18n/helpers';

// The key of a checkout whose answer was lost to the network, kept across app restarts so that
// placing the same cart again returns that order instead of creating a second one.
const PENDING_CHECKOUT_KEY = 'oyoo.pendingCheckout.v1';

export default function Checkout() {
  const { client } = useAuth();
  const t = useT();
  // Keeps the bottom button above the phone's navigation bar (Android draws apps edge to edge).
  const insets = useSafeAreaInsets();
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
  const [tip, setTip] = useState(0);
  // One key per checkout session: retries after a network failure cannot create a second order.
  const idempotencyKey = useRef(Crypto.randomUUID());

  useEffect(() => {
    if (!addressId && addresses[0]) setAddressId(deliveryPoint?.addressId ?? addresses[0].id);
  }, [addresses, addressId, deliveryPoint?.addressId]);

  const itemsSignature = JSON.stringify(cart.toCheckoutItems());
  const cartSignature = `${cart.store?.id ?? ''}|${itemsSignature}`;
  useEffect(() => {
    void readJson<{ key: string; cart: string }>(PENDING_CHECKOUT_KEY).then((pending) => {
      if (pending?.cart === cartSignature) idempotencyKey.current = pending.key;
    });
  }, [cartSignature]);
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
      tip,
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
  }, [client, cart.store?.id, addressId, promo, itemsSignature, scheduledFor, tip]);

  if (!cart.lines.length || !cart.store) {
    return (
      <EmptyState
        title={t('cart.empty')}
        actionLabel={t('cart.browse')}
        onAction={() => router.navigate('/(tabs)')}
      />
    );
  }

  const promoError = quote?.errors.find((e) => e.code.startsWith('promo'));
  // What the restaurant deal did to this quote, when it did not simply apply.
  const deal = quote?.deal;
  const dealNotice = !deal
    ? null
    : deal.applied
      ? deal.promo_replaced
        ? t('deal.promoReplaced')
        : null
      : quote!.subtotal < deal.min_subtotal
        ? t('deal.addMore', {
            amount: formatMoney(deal.min_subtotal - quote!.subtotal, quote!.currency),
            percent: Math.round(deal.percent_bps / 100),
          })
        : promo
          ? t('deal.promoBetter')
          : null;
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
      tip,
    });
    if (!r.ok) {
      setPlacing(false);
      setPlaceError(r.error);
      if (isConnectionError(r.error)) {
        void writeJson(PENDING_CHECKOUT_KEY, { key: idempotencyKey.current, cart: cartSignature });
      }
      return;
    }
    void writeJson(PENDING_CHECKOUT_KEY, null);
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
          <AppText variant="h3">{t('home.deliverTo')}</AppText>
          {addresses.length === 0 ? (
            <AppText muted>{t('checkout.addAddressFirst')}</AppText>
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
                  <AppText variant="bodyStrong">{addressLabel(t, a.label)}</AppText>
                  <AppText variant="caption" muted>
                    {[a.line1, a.line2, a.city].filter(Boolean).join(', ')}
                  </AppText>
                </View>
              </Pressable>
            ))
          )}
          <Button
            title={t('addresses.addNew')}
            variant="secondary"
            onPress={() => router.push('/addresses/new')}
          />
          <TextField
            label={t('addresses.instructions')}
            value={instructions}
            onChangeText={setInstructions}
            maxLength={500}
            placeholder={t('checkout.instructionsPlaceholder')}
            multiline
          />
        </Card>

        <Card>
          <AppText variant="h3">{t('checkout.deliveryTime')}</AppText>
          <DeliveryTimePicker
            storeId={cart.store.id}
            value={scheduledFor}
            onChange={setScheduledFor}
          />
        </Card>

        <Card>
          <AppText variant="h3">{t('checkout.promo')}</AppText>
          <View style={styles.promoRow}>
            <View style={{ flex: 1 }}>
              <TextField
                label={t('checkout.code')}
                value={promoInput}
                onChangeText={setPromoInput}
                autoCapitalize="characters"
                autoCorrect={false}
                error={promo && promoError ? promoError.message : null}
              />
            </View>
            <Button
              title={promo ? t('checkout.remove') : t('checkout.apply')}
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
          {promo && quote && !promoError && quote.discount > 0 && !quote.deal?.applied ? (
            <Alert
              tone="success"
              message={t('checkout.promoApplied', {
                code: promo,
                amount: formatMoney(quote.discount, quote.currency),
              })}
            />
          ) : null}
        </Card>

        <TipPicker
          value={tip}
          onChange={setTip}
          currency={quote?.currency ?? settings?.currency ?? 'PKR'}
        />

        <Card>
          <AppText variant="h3">{t('checkout.payment')}</AppText>
          <PaymentOption
            selected={method === 'cash'}
            onPress={() => setMethod('cash')}
            title={t('checkout.cash')}
            detail={t('checkout.cashDetail')}
          />
          {settings?.online_payments_enabled ? (
            <PaymentOption
              selected={method === 'online'}
              onPress={() => setMethod('online')}
              title={t('checkout.online')}
              detail={t('checkout.onlineDetail')}
            />
          ) : (
            <AppText variant="small" muted>
              {t('checkout.onlineUnavailable')}
            </AppText>
          )}
        </Card>

        <Card>
          <AppText variant="h3">{t('checkout.summary', { store: cart.store.name })}</AppText>
          {!addressId ? (
            <AppText muted>{t('checkout.chooseAddress')}</AppText>
          ) : quoting && !quote ? (
            <LoadingState label={t('checkout.calculating')} />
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
                discountLabel={
                  quote.deal?.applied
                    ? t('deal.applied', { percent: Math.round(quote.deal.percent_bps / 100) })
                    : undefined
                }
                value={{
                  subtotal: quote.subtotal,
                  discount: quote.discount,
                  deliveryFee: quote.delivery_fee,
                  serviceFee: quote.service_fee,
                  tax: quote.tax,
                  tip: quote.tip,
                  total: quote.total,
                }}
              />
              <AppText variant="small" muted>
                {scheduledFor
                  ? t('checkout.scheduledFor', {
                      time: new Date(scheduledFor).toLocaleString([], {
                        weekday: 'short',
                        hour: 'numeric',
                        minute: '2-digit',
                      }),
                    })
                  : t('checkout.eta', { minutes: quote.estimated_minutes })}
              </AppText>
              {otherErrors.map((e) => (
                <Alert key={`${e.code}-${e.item ?? ''}`} message={e.message} />
              ))}
            </>
          ) : null}
        </Card>
        {dealNotice ? <Alert tone="info" message={dealNotice} /> : null}
        {placeError ? <Alert message={placeError} /> : null}
        {isConnectionError(placeError) ? (
          <Alert tone="info" message={t('checkout.safeRetry')} />
        ) : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: theme.spacing.lg + insets.bottom }]}>
        <Button
          title={
            quote?.ok
              ? t(
                  method === 'online'
                    ? 'checkout.pay'
                    : scheduledFor
                      ? 'checkout.schedule'
                      : 'checkout.placeTotal',
                  { amount: formatMoney(quote.total, quote.currency) },
                )
              : t('checkout.place')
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
