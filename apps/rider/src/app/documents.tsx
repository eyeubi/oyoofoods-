import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  listMyDocuments,
  submitDocument,
  type DocumentType,
  type VerificationDocument,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, ApprovalBadge, AppText, Button, Card, Chip, Screen, useAuth } from '@oyoo/ui';
import { pickDocument } from '@/lib/documents';

const TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: 'national_id', label: 'National ID' },
  { value: 'driving_license', label: 'Driving licence' },
  { value: 'vehicle_registration', label: 'Vehicle registration' },
  { value: 'other', label: 'Other' },
];

export default function Documents() {
  const { client, session } = useAuth();
  const [docs, setDocs] = useState<VerificationDocument[]>([]);
  const [type, setType] = useState<DocumentType>('national_id');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await listMyDocuments(client, null);
    if (r.ok) setDocs(r.data);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload() {
    const file = await pickDocument();
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const r = await submitDocument(client, {
      userId: session!.user.id,
      storeId: null,
      docType: type,
      fileUri: file.uri,
      mimeType: file.mimeType,
    });
    setBusy(false);
    setMessage(
      r.ok
        ? { tone: 'success', text: 'Document uploaded for review.' }
        : { tone: 'error', text: r.error },
    );
    await load();
  }

  return (
    <Screen scroll>
      <AppText muted>
        Documents are stored privately and only Oyoo Foods reviewers can see them. Accepted formats:
        JPEG, PNG or PDF up to 10 MB.
      </AppText>
      {message ? <Alert tone={message.tone} message={message.text} /> : null}
      <Card>
        <AppText variant="h3">Upload a document</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TYPES.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={type === t.value}
              onPress={() => setType(t.value)}
            />
          ))}
        </View>
        <Button title="Choose file" onPress={upload} loading={busy} />
      </Card>
      {docs.map((d) => (
        <Card key={d.id}>
          <AppText variant="bodyStrong">
            {TYPES.find((t) => t.value === d.doc_type)?.label ?? d.doc_type}
          </AppText>
          <ApprovalBadge status={d.status} />
          <AppText variant="small" muted>
            Uploaded {new Date(d.created_at).toLocaleDateString()}
          </AppText>
          {d.review_note ? (
            <AppText variant="caption" muted>
              Reviewer note: {d.review_note}
            </AppText>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
