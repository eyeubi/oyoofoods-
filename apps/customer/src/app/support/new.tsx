import { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { createSupportTicket, type TicketCategory } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, AppText, Button, Card, Chip, Screen, TextField, useAuth } from '@oyoo/ui';

const TOPICS: Array<{ value: TicketCategory; label: string }> = [
  { value: 'order_issue', label: 'Problem with an order' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'payment', label: 'Payment or refund' },
  { value: 'account', label: 'My account' },
  { value: 'other', label: 'Something else' },
];

export default function NewSupportRequest() {
  const { order, orderNumber } = useLocalSearchParams<{ order?: string; orderNumber?: string }>();
  const { client } = useAuth();
  const [category, setCategory] = useState<TicketCategory>(order ? 'order_issue' : 'other');
  const [subject, setSubject] = useState(orderNumber ? `Help with ${orderNumber}` : '');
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
      orderId: order ?? null,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    router.replace({ pathname: '/support/[id]', params: { id: r.data } });
  }

  return (
    <Screen scroll>
      {error ? <Alert message={error} /> : null}
      {orderNumber ? <Alert tone="info" message={`About order ${orderNumber}`} /> : null}
      <Card>
        <AppText variant="h3">What is it about?</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TOPICS.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={category === t.value}
              onPress={() => setCategory(t.value)}
            />
          ))}
        </View>
        <TextField label="Subject" value={subject} onChangeText={setSubject} maxLength={150} />
        <TextField
          label="Message"
          value={body}
          onChangeText={setBody}
          maxLength={5000}
          multiline
          placeholder="Tell us what happened. Please don't share card numbers or passwords."
          style={{ minHeight: 120, textAlignVertical: 'top' }}
        />
      </Card>
      <Button
        title="Send"
        onPress={send}
        loading={sending}
        disabled={subject.trim().length < 3 || !body.trim()}
        testID="send-ticket"
      />
    </Screen>
  );
}
