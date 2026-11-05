import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { getStoreMenu } from '@oyoo/api-client';
import { deliverySlots, SCHEDULE_MAX_DAYS, type OpeningSlot } from '@oyoo/domain';
import { theme } from '@oyoo/theme';
import { AppText, Chip, useAuth, useT } from '@oyoo/ui';
import { menuCache } from '@/state/menuCache';

const time = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLabel = (d: Date, i: number, t: ReturnType<typeof useT>) =>
  i === 0
    ? t('schedule.today')
    : i === 1
      ? t('schedule.tomorrow')
      : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });

/**
 * "As soon as possible" or a scheduled time. Slots follow the restaurant's opening hours; the
 * server checks the chosen time again when quoting and placing the order.
 */
export function DeliveryTimePicker({
  storeId,
  value,
  onChange,
}: {
  storeId: string;
  value: string | null;
  onChange: (iso: string | null) => void;
}) {
  const { client } = useAuth();
  const t = useT();
  const [hours, setHours] = useState<OpeningSlot[] | null>(menuCache.get(storeId)?.hours ?? null);
  const [dayIndex, setDayIndex] = useState(0);

  useEffect(() => {
    if (hours) return;
    void getStoreMenu(client, storeId).then((r) => {
      if (r.ok) {
        menuCache.set(r.data);
        setHours(r.data.hours);
      }
    });
  }, [client, storeId, hours]);

  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: SCHEDULE_MAX_DAYS }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      return { date: d, offset: i, slots: deliverySlots(d, hours ?? []) };
    }).filter((d) => d.slots.length);
  }, [hours]);

  const scheduled = value !== null;
  const selectedDay = days[Math.min(dayIndex, Math.max(days.length - 1, 0))];

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View style={styles.row}>
        <Chip label={t('schedule.asap')} selected={!scheduled} onPress={() => onChange(null)} />
        <Chip
          label={t('schedule.later')}
          selected={scheduled}
          onPress={() => {
            const first = selectedDay?.slots[0];
            if (first) onChange(first.toISOString());
          }}
        />
      </View>
      {scheduled ? (
        days.length ? (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.row}
            >
              {days.map((d, i) => (
                <Chip
                  key={d.date.toISOString()}
                  label={dayLabel(d.date, d.offset, t)}
                  selected={i === dayIndex}
                  onPress={() => {
                    setDayIndex(i);
                    onChange(d.slots[0]!.toISOString());
                  }}
                />
              ))}
            </ScrollView>
            <View style={[styles.row, styles.wrap]}>
              {selectedDay?.slots.map((s) => (
                <Chip
                  key={s.toISOString()}
                  label={time(s)}
                  selected={value === s.toISOString()}
                  onPress={() => onChange(s.toISOString())}
                />
              ))}
            </View>
          </>
        ) : (
          <AppText variant="small" muted>
            {t('schedule.none', { days: SCHEDULE_MAX_DAYS })}
          </AppText>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: theme.spacing.sm },
  wrap: { flexWrap: 'wrap' },
});
