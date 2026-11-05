import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { getStoreHours, setStoreHours, type HoursSlot } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  LoadingState,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

interface DayForm {
  open: boolean;
  opens: string;
  closes: string;
}

export default function Hours() {
  const { client } = useAuth();
  const { store, canEditMenu } = useCurrentStore();
  const t = useT();
  const dayName = (d: number) => t(`day.${d}`);
  const [days, setDays] = useState<DayForm[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void getStoreHours(client, store.id).then((r) => {
      if (!r.ok) return setError(r.error);
      setDays(
        DAYS.map((_, d) => {
          const slot = r.data.find((h) => h.day_of_week === d);
          // With no schedule at all, the store is open whenever its switch is on; start from a sensible template.
          return slot
            ? { open: true, opens: slot.opens_at, closes: slot.closes_at }
            : { open: r.data.length === 0, opens: '10:00', closes: '22:00' };
        }),
      );
    });
  }, [client, store.id]);

  if (!days) return error ? <Alert message={error} /> : <LoadingState />;

  async function save() {
    const slots: HoursSlot[] = [];
    for (const [d, f] of days!.entries()) {
      if (!f.open) continue;
      if (!TIME.test(f.opens) || !TIME.test(f.closes) || f.opens === f.closes) {
        setError(t('hours.invalid', { day: dayName(d) }));
        return;
      }
      slots.push({ day_of_week: d, opens_at: f.opens, closes_at: f.closes });
    }
    setSaving(true);
    setError(null);
    const r = await setStoreHours(client, store.id, slots);
    setSaving(false);
    if (r.ok) router.back();
    else setError(r.error);
  }

  return (
    <Screen scroll>
      <AppText muted>{t('hours.intro', { tz: store.timezone })}</AppText>
      {error ? <Alert message={error} /> : null}
      {days.map((f, d) => (
        <Card key={d}>
          <View style={styles.row}>
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {dayName(d)}
            </AppText>
            <AppText variant="small" muted>
              {f.open ? t('hours.open') : t('hours.closed')}
            </AppText>
            <Switch
              value={f.open}
              disabled={!canEditMenu}
              onValueChange={(v) => setDays(days.map((x, i) => (i === d ? { ...x, open: v } : x)))}
              trackColor={{ true: theme.colors.primary, false: theme.colors.border }}
              thumbColor={theme.colors.surface}
              accessibilityLabel={t('hours.dayOpenA11y', { day: dayName(d) })}
            />
          </View>
          {f.open ? (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <TextField
                  label={t('hours.opens')}
                  value={f.opens}
                  onChangeText={(v) =>
                    setDays(days.map((x, i) => (i === d ? { ...x, opens: v } : x)))
                  }
                  placeholder="09:00"
                  maxLength={5}
                  editable={canEditMenu}
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  label={t('hours.closes')}
                  value={f.closes}
                  onChangeText={(v) =>
                    setDays(days.map((x, i) => (i === d ? { ...x, closes: v } : x)))
                  }
                  placeholder="23:00"
                  maxLength={5}
                  editable={canEditMenu}
                />
              </View>
            </View>
          ) : null}
        </Card>
      ))}
      {canEditMenu ? <Button title={t('hours.save')} onPress={save} loading={saving} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
});
