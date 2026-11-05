import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { listStoreReviews, type StoreReview } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText, Card, useAuth, useT } from '@oyoo/ui';

/** The latest reviews of a store, shown under its menu. */
export function StoreReviews({ storeId }: { storeId: string }) {
  const { client } = useAuth();
  const t = useT();
  const [reviews, setReviews] = useState<StoreReview[]>([]);

  useEffect(() => {
    void listStoreReviews(client, storeId, { limit: 5 }).then((r) => r.ok && setReviews(r.data));
  }, [client, storeId]);

  if (!reviews.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.xl }}>
      <AppText variant="h3" accessibilityRole="header">
        {t('reviews.title')}
      </AppText>
      {reviews.map((r) => (
        <Card key={r.id}>
          <AppText variant="bodyStrong" color={theme.colors.warning}>
            {'★'.repeat(r.rating)}
            {'☆'.repeat(5 - r.rating)}
          </AppText>
          {r.comment ? <AppText>{r.comment}</AppText> : null}
          <AppText variant="small" muted>
            {r.author} · {new Date(r.created_at).toLocaleDateString()}
          </AppText>
          {r.merchant_reply ? (
            <AppText variant="caption" muted>
              {t('reviews.reply', { reply: r.merchant_reply })}
            </AppText>
          ) : null}
        </Card>
      ))}
    </View>
  );
}
