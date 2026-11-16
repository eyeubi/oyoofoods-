import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { OrderDetail } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, Button, useT } from '@oyoo/ui';
import { useReorder } from '@/state/reorder';

/**
 * "Order again": puts a past order back in the cart (checked against today's menu) and opens the
 * cart. When the cart holds another restaurant's items it asks before replacing them.
 */
export function ReorderButton({
  order,
  variant = 'secondary',
  compact = false,
}: {
  /** The order itself, or its id (loaded when tapped). */
  order: OrderDetail | string;
  variant?: 'primary' | 'secondary';
  compact?: boolean;
}) {
  const t = useT();
  const reorder = useReorder();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [otherStore, setOtherStore] = useState<string | null>(null);

  async function run(replaceCart = false) {
    setBusy(true);
    setNotice(null);
    const r = await reorder(order, { replaceCart });
    setBusy(false);
    if (r.status === 'added') {
      setOtherStore(null);
      router.push({ pathname: '/cart', params: r.skipped ? { skipped: String(r.skipped) } : {} });
    } else if (r.status === 'different_store') setOtherStore(r.store);
    else if (r.status === 'nothing_available') setNotice(t('reorder.nothing'));
    else setNotice(r.error);
  }

  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Button
        title={t('order.again')}
        variant={variant}
        fullWidth={!compact}
        onPress={() => void run()}
        loading={busy && !otherStore}
        testID="reorder"
      />
      {otherStore ? (
        <>
          <Alert tone="warning" message={t('reorder.otherStore', { store: otherStore })} />
          <Button
            title={t('reorder.replace')}
            variant="primary"
            fullWidth={!compact}
            onPress={() => void run(true)}
            loading={busy}
          />
        </>
      ) : null}
      {notice ? <Alert tone="info" message={notice} /> : null}
    </View>
  );
}
