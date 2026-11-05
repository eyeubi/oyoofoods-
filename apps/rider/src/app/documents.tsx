import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  listMyDocuments,
  submitDocument,
  type DocumentType,
  type VerificationDocument,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, ApprovalBadge, AppText, Button, Card, Chip, Screen, useAuth, useT } from '@oyoo/ui';
import { pickDocument } from '@/lib/documents';

const TYPES: DocumentType[] = ['national_id', 'driving_license', 'vehicle_registration', 'other'];

export default function Documents() {
  const { client, session } = useAuth();
  const t = useT();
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
      r.ok ? { tone: 'success', text: t('docs.uploaded') } : { tone: 'error', text: r.error },
    );
    await load();
  }

  return (
    <Screen scroll>
      <AppText muted>{t('docs.privacy')}</AppText>
      {message ? <Alert tone={message.tone} message={message.text} /> : null}
      <Card>
        <AppText variant="h3">{t('docs.upload')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TYPES.map((d) => (
            <Chip key={d} label={t(`docs.${d}`)} selected={type === d} onPress={() => setType(d)} />
          ))}
        </View>
        <Button title={t('docs.choose')} onPress={upload} loading={busy} />
      </Card>
      {docs.map((d) => (
        <Card key={d.id}>
          <AppText variant="bodyStrong">
            {TYPES.includes(d.doc_type) ? t(`docs.${d.doc_type}`) : d.doc_type}
          </AppText>
          <ApprovalBadge status={d.status} />
          <AppText variant="small" muted>
            {t('docs.uploadedOn', { date: new Date(d.created_at).toLocaleDateString() })}
          </AppText>
          {d.review_note ? (
            <AppText variant="caption" muted>
              {t('docs.reviewerNote', { note: d.review_note })}
            </AppText>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
