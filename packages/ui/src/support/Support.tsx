import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  createSupportTicket,
  getTicket,
  listMyTickets,
  replyToTicket,
  type TicketCategory,
  type TicketMessage,
  type TicketSummary,
} from '@oyoo/api-client';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@oyoo/theme';
import { useAuth } from '../auth/AuthProvider';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Chip } from '../components/Controls';
import { Card, Screen } from '../components/Layout';
import { Alert, EmptyState, ErrorState, LoadingState } from '../components/States';
import { Badge } from '../components/StatusBadge';
import { TextField } from '../components/TextField';
import { useT } from '../i18n/I18nProvider';

export const TICKET_STATUS: Record<
  TicketSummary['status'],
  { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }
> = {
  open: { label: 'Waiting for support', tone: 'warning' },
  in_progress: { label: 'Support replied', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
};

export type SupportTopic = { value: TicketCategory; label: string };

/** Topics each app offers when contacting support. */
export const SUPPORT_TOPICS: Record<'customer' | 'rider' | 'merchant', SupportTopic[]> = {
  customer: [
    { value: 'order_issue', label: 'Problem with an order' },
    { value: 'delivery', label: 'Delivery' },
    { value: 'payment', label: 'Payment or refund' },
    { value: 'account', label: 'My account' },
    { value: 'other', label: 'Something else' },
  ],
  rider: [
    { value: 'delivery', label: 'A delivery' },
    { value: 'payment', label: 'Earnings or cash' },
    { value: 'rider', label: 'Approval or documents' },
    { value: 'account', label: 'My account' },
    { value: 'other', label: 'Something else' },
  ],
  merchant: [
    { value: 'order_issue', label: 'An order' },
    { value: 'payment', label: 'Payouts or commission' },
    { value: 'merchant', label: 'My store or menu' },
    { value: 'account', label: 'My account' },
    { value: 'other', label: 'Something else' },
  ],
};

export function SupportListScreen({
  intro,
  onNew,
  onOpen,
}: {
  intro: string;
  onNew: () => void;
  onOpen: (ticketId: string) => void;
}) {
  const { client } = useAuth();
  const t = useT();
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

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !tickets) return <ErrorState message={error} onRetry={load} />;

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.list}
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
          <AppText muted>{intro}</AppText>
          <Button title={t('support.newRequest')} onPress={onNew} />
        </View>
      }
      ListEmptyComponent={
        tickets ? (
          <EmptyState title={t('support.emptyTitle')} message={t('support.emptyBody')} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => onOpen(item.id)} accessibilityRole="button">
          <Card>
            <AppText variant="bodyStrong">{item.subject}</AppText>
            <Badge
              label={t(`support.status.${item.status}`)}
              tone={TICKET_STATUS[item.status].tone}
            />
            <AppText variant="caption" muted>
              {item.order ? `${item.order.order_number} · ` : ''}
              {t('support.updated', { time: new Date(item.updated_at).toLocaleString() })}
            </AppText>
          </Card>
        </Pressable>
      )}
    />
  );
}

export function NewSupportRequestScreen({
  app,
  topics,
  order,
  onCreated,
}: {
  app: 'customer' | 'rider' | 'merchant';
  topics: SupportTopic[];
  order?: { id: string; number: string } | null;
  onCreated: (ticketId: string) => void;
}) {
  const { client } = useAuth();
  const t = useT();
  // Topics without a translation (custom ones from an app) keep their own label.
  const tr = (key: string, fallback: string) => {
    const v = t(key);
    return v === key ? fallback : v;
  };
  const [category, setCategory] = useState<TicketCategory>(
    order ? (topics.find((t) => t.value === 'order_issue')?.value ?? topics[0]!.value) : 'other',
  );
  const [subject, setSubject] = useState(
    order ? t('support.helpWith', { number: order.number }) : '',
  );
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    const r = await createSupportTicket(client, {
      category,
      subject,
      body,
      orderId: order?.id ?? null,
      app,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onCreated(r.data);
  }

  return (
    <Screen scroll>
      {error ? <Alert message={error} /> : null}
      {order ? (
        <Alert tone="info" message={t('support.aboutOrder', { number: order.number })} />
      ) : null}
      <Card>
        <AppText variant="h3">{t('support.whatAbout')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {topics.map((topic) => (
            <Chip
              key={topic.value}
              label={tr(`support.topic.${app}.${topic.value}`, topic.label)}
              selected={category === topic.value}
              onPress={() => setCategory(topic.value)}
            />
          ))}
        </View>
        <TextField
          label={t('support.subject')}
          value={subject}
          onChangeText={setSubject}
          maxLength={150}
        />
        <TextField
          label={t('support.message')}
          value={body}
          onChangeText={setBody}
          maxLength={5000}
          multiline
          placeholder={t('support.messagePlaceholder')}
          style={{ minHeight: 120, textAlignVertical: 'top' }}
        />
      </Card>
      <Button
        title={t('common.send')}
        onPress={send}
        loading={sending}
        disabled={subject.trim().length < 3 || !body.trim()}
        testID="send-ticket"
      />
    </Screen>
  );
}

type Ticket = TicketSummary & { user_id: string; messages: TicketMessage[] };

export function SupportConversationScreen({
  ticketId,
  onTitle,
}: {
  ticketId: string;
  /** Lets the route set its header title once the ticket loads. */
  onTitle?: (title: string) => void;
}) {
  const { client, session } = useAuth();
  const t = useT();
  // Keeps the message box above the phone's navigation bar.
  const insets = useSafeAreaInsets();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await getTicket(client, ticketId);
    if (r.ok) {
      setTicket(r.data);
      setError(null);
      onTitle?.(r.data.subject);
    } else setError(r.error);
  }, [client, ticketId, onTitle]);

  useEffect(() => {
    void load();
    // New replies arrive as notifications; re-read when one lands for this ticket.
    const channel = client
      .channel(`ticket-${ticketId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          if ((payload.new as { data?: { ticket_id?: string } }).data?.ticket_id === ticketId)
            void load();
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, ticketId, load]);

  if (error && !ticket) return <ErrorState message={error} onRetry={load} />;
  if (!ticket) return <LoadingState />;

  const closed = ticket.status === 'closed';

  async function send() {
    setSending(true);
    setSendError(null);
    const r = await replyToTicket(client, { ticketId, userId: session!.user.id, body: reply });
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
      <ScrollView contentContainerStyle={styles.body}>
        <Badge
          label={t(`support.status.${ticket.status}`)}
          tone={TICKET_STATUS[ticket.status].tone}
        />
        {ticket.order ? (
          <AppText variant="caption" muted>
            {t('support.order', { number: ticket.order.order_number })}
          </AppText>
        ) : null}
        {ticket.messages.map((m) => {
          const mine = m.author_id === ticket.user_id;
          return (
            <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
              <AppText variant="small" muted>
                {mine ? t('support.you') : t('support.agent')} ·{' '}
                {new Date(m.created_at).toLocaleString()}
              </AppText>
              <AppText>{m.body}</AppText>
            </View>
          );
        })}
      </ScrollView>
      <View style={[styles.composer, { paddingBottom: theme.spacing.lg + insets.bottom }]}>
        {sendError ? <Alert message={sendError} /> : null}
        {closed ? (
          <AppText muted>{t('support.closedNote')}</AppText>
        ) : (
          <>
            <TextField
              label={t('support.reply')}
              value={reply}
              onChangeText={setReply}
              maxLength={5000}
              multiline
            />
            <Button
              title={t('common.send')}
              onPress={send}
              loading={sending}
              disabled={!reply.trim()}
            />
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  list: { padding: theme.spacing.lg, gap: theme.spacing.md },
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
