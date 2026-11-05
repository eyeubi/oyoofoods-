import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { listStoreReviews, replyToReview, type StoreReview } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Card, EmptyState, TextField, useAuth, useT } from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

export default function Reviews() {
  const { client } = useAuth();
  const { store, canEditMenu } = useCurrentStore();
  const t = useT();
  const [reviews, setReviews] = useState<StoreReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const r = await listStoreReviews(client, store.id, { limit: 50 });
    if (r.ok) {
      setReviews(r.data);
      setError(null);
    } else setError(r.error);
  }, [client, store.id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.list}
      data={reviews ?? []}
      keyExtractor={(r) => r.id}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={theme.colors.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.md }}>
          {error ? <Alert message={error} /> : null}
          <Card>
            <AppText variant="display" color={theme.colors.primaryPressed}>
              {Number(store.rating_avg).toFixed(1)} ★
            </AppText>
            <AppText muted>{t('reviews.count', { count: store.rating_count })}</AppText>
          </Card>
        </View>
      }
      ListEmptyComponent={
        reviews ? (
          <EmptyState title={t('reviews.empty')} message={t('reviews.emptyBody')} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <ReviewCard review={item} canReply={canEditMenu} onReplied={load} />
      )}
    />
  );
}

function ReviewCard({
  review,
  canReply,
  onReplied,
}: {
  review: StoreReview;
  canReply: boolean;
  onReplied: () => Promise<void>;
}) {
  const { client } = useAuth();
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [reply, setReply] = useState(review.merchant_reply ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const r = await replyToReview(client, review.id, reply);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setEditing(false);
    await onReplied();
  }

  return (
    <Card>
      <AppText variant="bodyStrong" color={theme.colors.warning}>
        {stars(review.rating)}
      </AppText>
      {review.comment ? <AppText>{review.comment}</AppText> : null}
      <AppText variant="small" muted>
        {review.author} · {new Date(review.created_at).toLocaleDateString()}
      </AppText>
      {review.merchant_reply && !editing ? (
        <View style={styles.reply}>
          <AppText variant="small" muted>
            {t('reviews.yourReply')}
          </AppText>
          <AppText>{review.merchant_reply}</AppText>
        </View>
      ) : null}
      {error ? <Alert message={error} /> : null}
      {editing ? (
        <>
          <TextField
            label={t('support.reply')}
            value={reply}
            onChangeText={setReply}
            maxLength={1000}
            multiline
          />
          <Button
            title={t('reviews.post')}
            onPress={save}
            loading={busy}
            disabled={!reply.trim()}
          />
        </>
      ) : canReply ? (
        <Button
          title={review.merchant_reply ? t('reviews.edit') : t('support.reply')}
          variant="ghost"
          onPress={() => setEditing(true)}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.spacing.lg, gap: theme.spacing.md },
  reply: {
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.primary,
    paddingLeft: theme.spacing.md,
    gap: theme.spacing.xs,
  },
});
