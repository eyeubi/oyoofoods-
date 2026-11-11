import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getStoreDeal, isDealLive, saveStoreDeal, type StoreDeal } from '@oyoo/api-client';
import { formatMoney, formatMoneyInput, parseMoneyInput } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Button,
  Card,
  Chip,
  LoadingState,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const PERCENTS = [5, 10, 15, 20, 25, 30, 40, 50];
/** How long a new or changed deal runs, in days (0 = until switched off). */
const DURATIONS = [0, 1, 3, 7, 30];

/** One automatic deal for the restaurant: a percentage off the food, paid for by the restaurant. */
export default function Deal() {
  const { client } = useAuth();
  const { store, canEditMenu, currency } = useCurrentStore();
  const t = useT();
  const [deal, setDeal] = useState<StoreDeal | null | undefined>(undefined);
  const [percent, setPercent] = useState(20);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [days, setDays] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'off' | null>(null);

  useEffect(() => {
    void getStoreDeal(client, store.id).then((r) => {
      if (!r.ok) return setError(r.error);
      setDeal(r.data);
      if (r.data) {
        setPercent(Math.round(r.data.percent_bps / 100));
        setMin(r.data.min_subtotal ? formatMoneyInput(r.data.min_subtotal, currency) : '');
        setMax(r.data.max_discount ? formatMoneyInput(r.data.max_discount, currency) : '');
        setDays(r.data.ends_at ? 7 : 0);
      }
    });
  }, [client, store.id, currency]);

  if (deal === undefined) return error ? <Alert message={error} /> : <LoadingState />;

  const live = deal ? isDealLive(deal) : false;
  const blocked = deal?.blocked_by_admin ?? false;

  async function save(active: boolean) {
    const minSubtotal = min.trim() ? parseMoneyInput(min, currency) : 0;
    const maxDiscount = max.trim() ? parseMoneyInput(max, currency) : null;
    if (minSubtotal === null || (max.trim() && !maxDiscount)) {
      setError(t('deal.invalidAmount'));
      return;
    }
    setSaving(active ? 'save' : 'off');
    setError(null);
    setNotice(null);
    const r = await saveStoreDeal(client, {
      storeId: store.id,
      percentBps: percent * 100,
      minSubtotal,
      maxDiscount,
      endsAt: active && days ? new Date(Date.now() + days * 86_400_000).toISOString() : null,
      active,
    });
    setSaving(null);
    if (!r.ok) return setError(r.error);
    setDeal(r.data);
    setNotice(active ? t('deal.saved') : t('deal.turnedOff'));
  }

  const status = blocked
    ? t('deal.statusBlocked')
    : live
      ? t('deal.statusLive', {
          percent: Math.round(deal!.percent_bps / 100),
          until: deal!.ends_at
            ? t('deal.statusUntil', { time: new Date(deal!.ends_at).toLocaleString() })
            : '',
        })
      : t('deal.statusOff');

  return (
    <Screen scroll>
      <AppText muted>{t('deal.intro')}</AppText>
      <Card>
        <AppText variant="small" muted>
          {t('deal.status')}
        </AppText>
        <AppText variant="h3" color={live ? theme.colors.success : undefined} testID="deal-status">
          {status}
        </AppText>
      </Card>
      {error ? <Alert message={error} /> : null}
      {notice ? <Alert tone="success" message={notice} /> : null}

      <Card>
        <AppText variant="h3">{t('deal.percent')}</AppText>
        <View style={styles.chips}>
          {PERCENTS.map((p) => (
            <Chip key={p} label={`${p}%`} selected={percent === p} onPress={() => setPercent(p)} />
          ))}
        </View>
        <TextField
          label={t('deal.minLabel')}
          hint={t('deal.minHint')}
          value={min}
          onChangeText={setMin}
          keyboardType="decimal-pad"
          placeholder="0"
          editable={canEditMenu}
        />
        <TextField
          label={t('deal.maxLabel')}
          hint={t('deal.maxHint')}
          value={max}
          onChangeText={setMax}
          keyboardType="decimal-pad"
          editable={canEditMenu}
        />
        <AppText variant="bodyStrong">{t('deal.duration')}</AppText>
        <View style={styles.chips}>
          {DURATIONS.map((d) => (
            <Chip
              key={d}
              label={d ? t('deal.days', { count: d }) : t('deal.noEnd')}
              selected={days === d}
              onPress={() => setDays(d)}
            />
          ))}
        </View>
        <AppText variant="small" muted>
          {t('deal.example', {
            percent,
            off: formatMoney(Math.round(200_000 * percent) / 100, currency),
            amount: formatMoney(200_000, currency),
          })}
        </AppText>
      </Card>

      {canEditMenu && !blocked ? (
        <>
          <Button
            title={live ? t('deal.update') : t('deal.start')}
            onPress={() => void save(true)}
            loading={saving === 'save'}
          />
          {live ? (
            <Button
              title={t('deal.turnOff')}
              variant="secondary"
              onPress={() => void save(false)}
              loading={saving === 'off'}
            />
          ) : null}
        </>
      ) : null}
      {!canEditMenu ? <Alert tone="info" message={t('deal.ownersOnly')} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
});
