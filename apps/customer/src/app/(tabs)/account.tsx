import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { fetchMyProfile, updateMyProfile } from '@oyoo/api-client';
import {
  Alert,
  AppText,
  Button,
  Card,
  LegalLinks,
  Logo,
  Screen,
  TextField,
  useAuth,
} from '@oyoo/ui';
import { SignInPrompt } from '@/components/SignInPrompt';
import { useAppState } from '@/state/app';

export default function Account() {
  const { client, status, session, signOut } = useAuth();
  const { addresses } = useAppState();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (status !== 'signedIn') return;
    void fetchMyProfile(client).then((r) => {
      if (!r.ok) return;
      setFullName(r.data.full_name ?? '');
      setPhone(r.data.phone ?? '');
      setEmail(r.data.email);
    });
  }, [client, status]);

  if (status !== 'signedIn' || !session) {
    return (
      <SignInPrompt
        title="Your account"
        message="Sign in to manage your profile, addresses and orders."
      />
    );
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    const r = await updateMyProfile(client, session!.user.id, {
      fullName,
      phone: phone.trim() || null,
    });
    setSaving(false);
    setMessage(
      r.ok ? { tone: 'success', text: 'Profile saved.' } : { tone: 'error', text: r.error },
    );
  }

  return (
    <Screen scroll>
      <Logo size={40} />
      <Card>
        <AppText variant="h3">Profile</AppText>
        {email ? <AppText muted>{email}</AppText> : null}
        {message ? <Alert tone={message.tone} message={message.text} /> : null}
        <TextField
          label="Full name"
          value={fullName}
          onChangeText={setFullName}
          autoComplete="name"
        />
        <TextField
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          hint="International format, e.g. +923001234567"
        />
        <Button title="Save profile" onPress={save} loading={saving} />
      </Card>
      <Card>
        <AppText variant="h3">Delivery addresses</AppText>
        <AppText muted>
          {addresses.length ? `${addresses.length} saved` : 'No saved addresses yet'}
        </AppText>
        <Button
          title="Manage addresses"
          variant="secondary"
          onPress={() => router.push('/addresses')}
        />
      </Card>
      <Card>
        <AppText variant="h3">Help & support</AppText>
        <AppText muted>Questions about an order, a payment or your account.</AppText>
        <Button
          title="Contact support"
          variant="secondary"
          onPress={() => router.push('/support')}
        />
      </Card>
      <Button title="Sign out" variant="ghost" onPress={signOut} />
      <Button
        title="Delete account"
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
    </Screen>
  );
}
