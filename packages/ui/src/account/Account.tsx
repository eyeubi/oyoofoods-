import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { deleteMyAccount, getPublicSettings, type PublicSettings } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { useAuth } from '../auth/AuthProvider';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Card, Screen } from '../components/Layout';
import { Alert } from '../components/States';
import { TextField } from '../components/TextField';

type Legal = Pick<PublicSettings, 'privacy_policy_url' | 'terms_url' | 'support_email'>;

function useLegal(): Legal | null {
  const { client } = useAuth();
  const [legal, setLegal] = useState<Legal | null>(null);
  useEffect(() => {
    void getPublicSettings(client).then((r) => r.ok && setLegal(r.data));
  }, [client]);
  return legal;
}

/** Privacy policy, terms and support email links, as configured by admins. */
export function LegalLinks({ compact = false }: { compact?: boolean }) {
  const legal = useLegal();
  if (!legal) return null;
  const links = [
    legal.privacy_policy_url ? { label: 'Privacy policy', url: legal.privacy_policy_url } : null,
    legal.terms_url ? { label: 'Terms of service', url: legal.terms_url } : null,
    !compact && legal.support_email
      ? { label: `Email ${legal.support_email}`, url: `mailto:${legal.support_email}` }
      : null,
  ].filter((l): l is { label: string; url: string } => l !== null);
  if (!links.length) return null;
  return (
    <View style={styles.links}>
      {links.map((l) => (
        <Pressable
          key={l.url}
          onPress={() => void Linking.openURL(l.url)}
          accessibilityRole="link"
          hitSlop={8}
        >
          <AppText variant="caption" color={theme.colors.primaryPressed} style={styles.link}>
            {l.label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * In-app account deletion (required by Google Play and the App Store). Explains what happens,
 * asks the person to type DELETE, then deletes and signs out.
 */
export function DeleteAccountScreen({ extraNotes = [] }: { extraNotes?: string[] }) {
  const { client, signOut } = useAuth();
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const r = await deleteMyAccount(client, confirm.trim());
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await signOut();
  }

  const notes = [
    'Your name, phone number, email, saved addresses and device registrations are removed.',
    'Order and payment records are kept for accounting and tax law, without your name, phone or address.',
    'You will be signed out and cannot sign in to this account again.',
    ...extraNotes,
  ];

  return (
    <Screen scroll>
      <Card>
        <AppText variant="h3">Delete your account</AppText>
        {notes.map((n) => (
          <AppText key={n} muted>
            • {n}
          </AppText>
        ))}
        <AppText variant="bodyStrong">This cannot be undone.</AppText>
      </Card>
      {error ? <Alert message={error} /> : null}
      <TextField
        label="Type DELETE to confirm"
        value={confirm}
        onChangeText={setConfirm}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <Button
        title="Delete my account"
        variant="danger"
        onPress={remove}
        loading={busy}
        disabled={confirm.trim() !== 'DELETE'}
        testID="delete-account"
      />
      <LegalLinks />
    </Screen>
  );
}

const styles = StyleSheet.create({
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
    justifyContent: 'center',
  },
  link: { textDecorationLine: 'underline' },
});
