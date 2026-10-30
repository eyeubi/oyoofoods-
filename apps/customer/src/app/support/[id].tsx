import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { getTicket, replyToTicket, type TicketMessage, type TicketSummary } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Badge,
  Button,
  ErrorState,
  LoadingState,
  TextField,
  useAuth,
} from '@oyoo/ui';
import { TICKET_STATUS } from '@/components/ticketStatus';

type Ticket = TicketSummary & { user_id: string; messages: TicketMessage[] };

export default function SupportConversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client, session } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await getTicket(client, id);
    if (r.ok) {
      setTicket(r.data);
      setError(null);
    } else setError(r.error);
  }, [client, id]);

  useEffect(() => {
    void load();
    // New replies arrive as notifications; re-read when one lands for this ticket.
    const channel = client
      .channel(`ticket-${id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          if ((payload.new as { data?: { ticket_id?: string } }).data?.ticket_id === id)
            void load();
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, id, load]);

  if (error && !ticket) return <ErrorState message={error} onRetry={load} />;
  if (!ticket) return <LoadingState />;

  const closed = ticket.status === 'closed';

  async function send() {
    setSending(true);
    setSendError(null);
    const r = await replyToTicket(client, { ticketId: id, userId: session!.user.id, body: reply });
    setSending(false);
    if (!r.ok) {
      setSendError(r.error);
      return;
    }
    setReply('');
    await load();
  }

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <Stack.Screen options={{ title: ticket.subject }} />
      <ScrollView contentContainerStyle={styles.body}>
        <Badge
          label={TICKET_STATUS[ticket.status].label}
          tone={TICKET_STATUS[ticket.status].tone}
        />
        {ticket.order ? (
          <AppText variant="caption" muted>
            Order {ticket.order.order_number}
          </AppText>
        ) : null}
        {ticket.messages.map((m) => {
          const mine = m.author_id === ticket.user_id;
          return (
            <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
              <AppText variant="small" muted>
                {mine ? 'You' : 'Oyoo support'} · {new Date(m.created_at).toLocaleString()}
              </AppText>
              <AppText>{m.body}</AppText>
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.composer}>
        {sendError ? <Alert message={sendError} /> : null}
        {closed ? (
          <AppText muted>
            This conversation is closed. Start a new request if you still need help.
          </AppText>
        ) : (
          <>
            <TextField
              label="Reply"
              value={reply}
              onChangeText={setReply}
              maxLength={5000}
              multiline
            />
            <Button title="Send" onPress={send} loading={sending} disabled={!reply.trim()} />
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.colors.background },
  body: { padding: theme.spacing.lg, gap: theme.spacing.md },
  bubble: {
    padding: theme.spacing.md,
    borderRadius: theme.radii.md,
    gap: theme.spacing.xs,
    maxWidth: '88%',
  },
  mine: { alignSelf: 'flex-end', backgroundColor: theme.colors.primarySoft },
  theirs: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  composer: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
});
