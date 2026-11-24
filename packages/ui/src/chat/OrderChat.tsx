import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import {
  countUnreadOrderMessages,
  getOrderChat,
  markOrderMessagesRead,
  ORDER_CHAT_OPEN_STATUSES,
  sendOrderMessage,
  type OrderMessage,
} from '@oyoo/api-client';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@oyoo/theme';
import { useAuth } from '../auth/AuthProvider';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Chip } from '../components/Controls';
import { Alert, ErrorState, LoadingState } from '../components/States';
import { TextField } from '../components/TextField';
import { useT } from '../i18n/I18nProvider';

type ChatRole = 'customer' | 'rider';

/** Ready-made messages, sent in the language the app is showing. */
const QUICK_REPLIES: Record<ChatRole, string[]> = {
  customer: [
    'chat.quick.customer.comingDown',
    'chat.quick.customer.callMe',
    'chat.quick.customer.gate',
  ],
  rider: [
    'chat.quick.rider.atRestaurant',
    'chat.quick.rider.onTheWay',
    'chat.quick.rider.arrived',
    'chat.quick.rider.landmark',
  ],
};

/** Re-runs `onChange` whenever a message in this order's chat is added or marked read. */
function useOrderChatChanges(orderId: string | null | undefined, onChange: () => void) {
  const { client } = useAuth();
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!orderId) return;
    const channel = client
      .channel(`order-chat-${orderId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'order_messages', filter: `order_id=eq.${orderId}` },
        () => latest.current(),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, orderId]);
}

/** Number of unread messages from the other side, kept live. */
export function useUnreadOrderMessages(orderId: string | null | undefined): number {
  const { client, session } = useAuth();
  const [count, setCount] = useState(0);
  const myId = session?.user.id;
  const load = useCallback(async () => {
    if (!orderId || !myId) return;
    setCount(await countUnreadOrderMessages(client, orderId, myId));
  }, [client, orderId, myId]);
  useEffect(() => {
    void load();
  }, [load]);
  useOrderChatChanges(orderId, () => void load());
  return orderId ? count : 0;
}

/**
 * Chat between the customer and the rider delivering an order. Open while a rider is on the job;
 * afterwards it stays readable. Both sides get a notification for each message.
 */
export function OrderChatScreen({
  orderId,
  role,
  onTitle,
}: {
  orderId: string;
  /** Who is using this screen; the other side's messages are labelled with the other role. */
  role: ChatRole;
  onTitle?: (title: string) => void;
}) {
  const { client, session } = useAuth();
  const t = useT();
  // Keeps the message box above the phone's navigation bar.
  const insets = useSafeAreaInsets();
  const [chat, setChat] = useState<{
    orderNumber: string;
    status: string;
    messages: OrderMessage[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const myId = session?.user.id;

  const load = useCallback(async () => {
    const r = await getOrderChat(client, orderId);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setChat(r.data);
    setError(null);
    onTitle?.(t('chat.title', { number: r.data.orderNumber }));
    if (r.data.messages.some((m) => !m.read_at && m.sender_id !== myId)) {
      void markOrderMessagesRead(client, orderId);
    }
  }, [client, orderId, myId, onTitle, t]);

  useEffect(() => {
    void load();
  }, [load]);
  useOrderChatChanges(orderId, () => void load());

  if (error && !chat) return <ErrorState message={error} onRetry={load} />;
  if (!chat) return <LoadingState />;

  const open = (ORDER_CHAT_OPEN_STATUSES as readonly string[]).includes(chat.status);
  const lastMine = [...chat.messages].reverse().find((m) => m.sender_id === myId);

  async function send(text: string) {
    setSending(true);
    setSendError(null);
    const r = await sendOrderMessage(client, orderId, text);
    setSending(false);
    if (!r.ok) {
      setSendError(r.error);
      return;
    }
    setDraft('');
    await load();
  }

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.body}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        <AppText variant="caption" muted center>
          {t(role === 'customer' ? 'chat.introCustomer' : 'chat.introRider')}
        </AppText>
        {chat.messages.map((m) => {
          const mine = m.sender_id === myId;
          return (
            <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
              <AppText variant="small" muted>
                {mine ? t('chat.you') : t(`chat.${m.sender_role}`)} ·{' '}
                {new Date(m.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </AppText>
              <AppText>{m.body}</AppText>
              {mine && m.id === lastMine?.id && m.read_at ? (
                <AppText variant="small" muted>
                  {t('chat.seen')}
                </AppText>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <View style={[styles.composer, { paddingBottom: theme.spacing.lg + insets.bottom }]}>
        {sendError ? <Alert message={sendError} /> : null}
        {open ? (
          <>
            <View style={styles.quick}>
              {QUICK_REPLIES[role].map((key) => (
                <Chip key={key} label={t(key)} onPress={() => void send(t(key))} />
              ))}
            </View>
            <TextField
              label={t('chat.message')}
              value={draft}
              onChangeText={setDraft}
              maxLength={500}
              multiline
            />
            <Button
              title={t('common.send')}
              onPress={() => void send(draft)}
              loading={sending}
              disabled={!draft.trim()}
            />
          </>
        ) : (
          <AppText muted>{t('chat.closed')}</AppText>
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
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  composer: {
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
});
