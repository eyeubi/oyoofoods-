import { useCallback, useEffect, useState } from 'react';
import {
  listMyDocuments,
  submitDocument,
  type DocumentType,
  type VerificationDocument,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { Alert, ApprovalBadge, AppText, Button, Card, Chip, Screen, useAuth, useT } from '@oyoo/ui';
import { View } from 'react-native';
import { pickDocument } from '@/lib/media';
import { useCurrentStore } from '@/state/merchant';

const TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: 'business_license', label: 'doc.type.business_license' },
  { value: 'food_permit', label: 'doc.type.food_permit' },
  { value: 'tax_certificate', label: 'doc.type.tax_certificate' },
  { value: 'national_id', label: 'doc.type.national_id' },
  { value: 'other', label: 'doc.type.other' },
];

export default function Documents() {
  const { client, session } = useAuth();
  const { store } = useCurrentStore();
  const t = useT();
  const [docs, setDocs] = useState<VerificationDocument[]>([]);
  const [type, setType] = useState<DocumentType>('business_license');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await listMyDocuments(client, store.id);
    if (r.ok) setDocs(r.data);
  }, [client, store.id]);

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
      storeId: store.id,
      docType: type,
      fileUri: file.uri,
      mimeType: file.mimeType,
    });
    setBusy(false);
    setMessage(
      r.ok ? { tone: 'success', text: t('doc.uploaded') } : { tone: 'error', text: r.error },
    );
    await load();
  }

  return (
    <Screen scroll>
      <AppText muted>{t('doc.intro')}</AppText>
      {message ? <Alert tone={message.tone} message={message.text} /> : null}
      <Card>
        <AppText variant="h3">{t('doc.uploadTitle')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          {TYPES.map((d) => (
            <Chip
              key={d.value}
              label={t(d.label)}
              selected={type === d.value}
              onPress={() => setType(d.value)}
            />
          ))}
        </View>
        <Button title={t('doc.choose')} onPress={upload} loading={busy} />
      </Card>
      {docs.map((d) => (
        <Card key={d.id}>
          <AppText variant="bodyStrong">
            {TYPES.some((x) => x.value === d.doc_type) ? t(`doc.type.${d.doc_type}`) : d.doc_type}
          </AppText>
          <ApprovalBadge status={d.status} />
          <AppText variant="small" muted>
            {t('doc.uploadedOn', { date: new Date(d.created_at).toLocaleDateString() })}
          </AppText>
          {d.review_note ? (
            <AppText variant="caption" muted>
              {t('doc.reviewerNote', { note: d.review_note })}
            </AppText>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
