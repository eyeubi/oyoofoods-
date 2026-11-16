import { StyleSheet, View } from 'react-native';
import type { SalesInsights as Insights } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, Card, useT } from '@oyoo/ui';

const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric' });

/** Best-selling dishes, busiest hours, kitchen speed, rating and reported problems for a period. */
export function SalesInsights({ insights, currency }: { insights: Insights; currency: string }) {
  const t = useT();
  const busiest = Math.max(1, ...insights.hours.map((h) => h.orders));
  const issueCount = insights.issues.reduce((n, i) => n + i.count, 0);

  return (
    <>
      <Card>
        <AppText variant="h3">{t('insights.topDishes')}</AppText>
        {insights.top_items.length === 0 ? <AppText muted>{t('insights.none')}</AppText> : null}
        {insights.top_items.map((item, i) => (
          <View key={item.name} style={styles.line}>
            <View style={[styles.rank, { backgroundColor: funPalette.tiles[i]!.bg }]}>
              <AppText variant="small" color={funPalette.tiles[i]!.fg}>
                {i + 1}
              </AppText>
            </View>
            <AppText style={{ flex: 1 }} numberOfLines={1}>
              {item.name}
            </AppText>
            <AppText variant="small" muted>
              {t('insights.sold', { count: item.quantity })}
            </AppText>
            <AppText variant="bodyStrong">{formatMoney(item.revenue, currency)}</AppText>
          </View>
        ))}
      </Card>

      <Card>
        <AppText variant="h3">{t('insights.busyHours')}</AppText>
        {insights.hours.length === 0 ? <AppText muted>{t('insights.none')}</AppText> : null}
        {insights.hours.map((h) => (
          <View key={h.hour} style={styles.line}>
            <AppText variant="small" muted style={styles.hour}>
              {hourLabel(h.hour)}
            </AppText>
            <View style={styles.track}>
              <View
                style={[
                  styles.bar,
                  { width: `${Math.max(6, (h.orders / busiest) * 100)}%` },
                  h.orders === busiest && styles.barTop,
                ]}
              />
            </View>
            <AppText variant="small">{h.orders}</AppText>
          </View>
        ))}
      </Card>

      <Card>
        <AppText variant="h3">{t('insights.kitchen')}</AppText>
        <View style={styles.line}>
          <AppText muted style={{ flex: 1 }}>
            {t('insights.readyTime')}
          </AppText>
          <AppText variant="bodyStrong">
            {insights.avg_ready_minutes === null
              ? '—'
              : t('insights.minutes', { n: insights.avg_ready_minutes })}
          </AppText>
        </View>
        <View style={styles.line}>
          <AppText muted style={{ flex: 1 }}>
            {t('insights.rating')}
          </AppText>
          <AppText variant="bodyStrong">
            {insights.rating.count
              ? `★ ${insights.rating.average?.toFixed(1)} · ${t('insights.reviews', { count: insights.rating.count })}`
              : '—'}
          </AppText>
        </View>
        <View style={styles.line}>
          <AppText muted style={{ flex: 1 }}>
            {t('insights.problems')}
          </AppText>
          <AppText variant="bodyStrong">{issueCount}</AppText>
        </View>
        {insights.issues.map((i) => (
          <AppText key={i.kind} variant="small" muted>
            {t(`insights.issue.${i.kind}`)}: {i.count}
          </AppText>
        ))}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  rank: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hour: { width: 52 },
  track: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.background,
    overflow: 'hidden',
  },
  bar: { height: 10, borderRadius: 5, backgroundColor: funPalette.gradients[0]![1] },
  barTop: { backgroundColor: funPalette.gradients[0]![0] },
});
