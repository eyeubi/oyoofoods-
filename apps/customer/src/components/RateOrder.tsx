import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { submitReview, type OrderDetail } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Card, TextField, useAuth, useT } from '@oyoo/ui';

function Stars({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange?: (n: number) => void;
  label: string;
}) {
  const t = useT();
  return (
    <View
      style={{ flexDirection: 'row', gap: theme.spacing.xs }}
      accessibilityLabel={t('rate.stars', { label, value })}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          disabled={!onChange}
          onPress={() => onChange?.(n)}
          accessibilityRole="button"
          accessibilityLabel={t('rate.star', { count: n })}
          hitSlop={6}
        >
          <Ionicons
            name={n <= value ? 'star' : 'star-outline'}
            size={onChange ? 34 : 20}
            color={n <= value ? theme.colors.warning : theme.colors.textMuted}
          />
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Rating card for a delivered order: restaurant stars (required), rider stars and a comment
 * (optional). After submitting it shows the review and any reply from the restaurant.
 */
export function RateOrder({ order, onDone }: { order: OrderDetail; onDone: () => Promise<void> }) {
  const { client } = useAuth();
  const t = useT();
  const [rating, setRating] = useState(0);
  const [riderRating, setRiderRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (order.review) {
    return (
      <Card>
        <AppText variant="h3">{t('rate.yours')}</AppText>
        <Stars value={order.review.rating} label={t('rate.restaurant')} />
        {order.review.comment ? <AppText>{order.review.comment}</AppText> : null}
        {order.review.merchant_reply ? (
          <AppText variant="caption" muted>
            {t('rate.replyFrom', {
              store: order.store?.name ?? t('rate.theRestaurant'),
              reply: order.review.merchant_reply,
            })}
          </AppText>
        ) : null}
      </Card>
    );
  }

  const deliveredAt = order.history.find((h) => h.to_status === 'delivered')?.created_at;
  if (deliveredAt && Date.now() - new Date(deliveredAt).getTime() > 14 * 86_400_000) return null;

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await submitReview(client, {
      orderId: order.id,
      rating,
      riderRating: riderRating || null,
      comment,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await onDone();
  }

  return (
    <Card>
      <AppText variant="h3">{t('rate.title')}</AppText>
      {error ? <Alert message={error} /> : null}
      <AppText variant="caption" muted>
        {t('rate.foodFrom', { store: order.store?.name ?? t('rate.theRestaurant') })}
      </AppText>
      <Stars value={rating} onChange={setRating} label={t('rate.restaurant')} />
      <AppText variant="caption" muted>
        {t('rate.delivery')}
      </AppText>
      <Stars value={riderRating} onChange={setRiderRating} label={t('rate.rider')} />
      <TextField
        label={t('rate.comment')}
        value={comment}
        onChangeText={setComment}
        maxLength={1000}
        multiline
      />
      <Button title={t('rate.submit')} onPress={submit} loading={busy} disabled={rating === 0} />
    </Card>
  );
}
