import * as DocumentPicker from 'expo-document-picker';

/** Picks a KYC document (photo or PDF). */
export async function pickDocument(): Promise<{ uri: string; mimeType: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return {
    uri: a.uri,
    mimeType:
      a.mimeType ?? (a.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
  };
}
