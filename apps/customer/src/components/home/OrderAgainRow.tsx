import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { listMyOrders, type OrderSummary } from '@oyoo/api-client';
import { formatMoney } from '@oyoo/domain';
import { funPalette, theme } from '@oyoo/theme';
import { AppText, useAuth, useT } from '@oyoo/ui';
import { ReorderButton } from '@/components/ReorderButton';
import { SectionTitle } from './HomeSections';

/** The latest delivered order from each restaurant, newest first. */
export function recentPerStore(orders: OrderSummary[], max = 6): OrderSummary[] {
  const seen = new Set<string>();
  const out: OrderSummary[] = [];
  for (const o of orders) {
    if (o.status !== 'delivered' || !o.store || seen.has(o.store.id)) continue;
    seen.add(o.store.id);
    out.push(o);
    if (out.length === max) break;
  }
  return out;
}

/** "Order again" on the home screen: recent restaurants with a one-tap reorder. Signed-in only. */
export function OrderAgainRow() {
  const { client, status } = useAuth();
  const t = useT();
  const [orders, setOrders] = useState<OrderSummary[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'signedIn') {
        setOrders([]);
        return;
      }
      let live = true;
      void listMyOrders(client, { limit: 30 }).then((r) => {
        if (live && r.ok) setOrders(recentPerStore(r.data));
      });
      return () => {
        live = false;
      };
    }, [client, status]),
  );

  if (!orders.length) return null;

  return (
    <View style={styles.section} testID="order-again">
      <View style={styles.pad}>
        <SectionTitle
          icon="refresh"
          tone={2}
          title={t('home.orderAgain')}
          subtitle={t('home.orderAgainSub')}
        />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {orders.map((o, i) => {
          const tone = funPalette.tiles[i % funPalette.tiles.length]!;
          return (
            <View key={o.id} style={[styles.card, { backgroundColor: tone.bg }]}>
              <Pressable
                onPress={() => router.push({ pathname: '/orders/[id]', params: { id: o.id } })}
                accessibilityRole="button"
                style={styles.head}
              >
                {o.store!.logo_url ? (
                  <Image source={o.store!.logo_url} style={styles.logo} contentFit="cover" />
                ) : (
                  <View style={[styles.logo, styles.initial]}>
                    <AppText variant="bodyStrong" color={tone.fg}>
                      {o.store!.name.charAt(0)}
                    </AppText>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {o.store!.name}
                  </AppText>
                  <AppText variant="small" muted numberOfLines={1}>
                    {t('home.orderAgainMeta', {
                      items: t('orders.items', { count: o.item_count }),
                      total: formatMoney(o.total, o.currency),
                    })}
                  </AppText>
                </View>
              </Pressable>
              <ReorderButton order={o.id} variant="primary" />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: theme.spacing.sm },
  pad: { paddingHorizontal: theme.spacing.lg },
  row: { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md },
  card: {
    width: 250,
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: 20,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  logo: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface },
  initial: { alignItems: 'center', justifyContent: 'center' },
});
