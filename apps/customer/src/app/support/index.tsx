import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { listMyTickets, type TicketSummary } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText, Badge, Button, Card, EmptyState, ErrorState, useAuth } from '@oyoo/ui';
import { TICKET_STATUS } from '@/components/ticketStatus';

export default function SupportList() {
  const { client } = useAuth();
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const r = await listMyTickets(client);
    if (r.ok) {
      setTickets(r.data);
      setError(null);
    } else setError(r.error);
  }, [client]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (error && !tickets) return <ErrorState message={error} onRetry={load} />;

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      data={tickets ?? []}
      keyExtractor={(t) => t.id}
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
          <AppText muted>
            Problem with an order, a payment or your account? Send us a message and our team will
            reply here. For an order, it is fastest to use “Get help” on the order itself.
          </AppText>
          <Button title="New request" onPress={() => router.push('/support/new')} />
        </View>
      }
      ListEmptyComponent={
        tickets ? (
          <EmptyState
            title="No requests yet"
            message="Your conversations with support appear here."
          />
        ) : undefined
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push({ pathname: '/support/[id]', params: { id: item.id } })}
          accessibilityRole="button"
        >
          <Card>
            <AppText variant="bodyStrong">{item.subject}</AppText>
            <Badge
              label={TICKET_STATUS[item.status].label}
              tone={TICKET_STATUS[item.status].tone}
            />
            <AppText variant="caption" muted>
              {item.order ? `${item.order.order_number} · ` : ''}updated{' '}
              {new Date(item.updated_at).toLocaleString()}
            </AppText>
          </Card>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: theme.spacing.lg, gap: theme.spacing.md },
});
