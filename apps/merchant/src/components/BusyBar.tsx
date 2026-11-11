import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { setStoreBusy } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Chip, useAuth, useT } from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const EXTRA = [10, 20, 30];

/**
 * "Rush? Add prep time" above the orders: any team member adds 10–30 minutes to the preparation time
 * for an hour, so customers see honest times. It ends by itself, or with "End now".
 */
export function BusyBar() {
  const { client } = useAuth();
  const { store, refresh } = useCurrentStore();
  const t = useT();
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = store.busy_extra_minutes > 0 && store.busy_until !== null;

  async function set(extra: number) {
    setSaving(extra);
    setError(null);
    const r = await setStoreBusy(client, store.id, extra, 60);
    if (r.ok) await refresh();
    else setError(r.error);
    setSaving(null);
  }

  return (
    <View style={[styles.bar, busy && styles.busy]} testID="busy-bar">
      {busy ? (
        <View style={styles.row}>
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {t('busy.on', {
              minutes: store.busy_extra_minutes,
              time: new Date(store.busy_until!).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
            })}
          </AppText>
          <Button
            title={t('busy.end')}
            variant="secondary"
            fullWidth={false}
            onPress={() => void set(0)}
            loading={saving === 0}
          />
        </View>
      ) : (
        <View style={styles.row}>
          <AppText variant="small" muted style={{ flex: 1 }}>
            {t('busy.prompt')}
          </AppText>
          {EXTRA.map((m) => (
            <Chip key={m} label={`+${m}`} onPress={() => void set(m)} selected={saving === m} />
          ))}
        </View>
      )}
      {error ? <Alert message={error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: theme.spacing.xs,
    padding: theme.spacing.sm,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  busy: { backgroundColor: theme.colors.warningSoft, borderColor: theme.colors.warning },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' },
});
