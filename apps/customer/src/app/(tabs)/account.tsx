import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { fetchMyProfile, updateMyProfile } from '@oyoo/api-client';
import {
  Alert,
  AppText,
  Button,
  Card,
  LanguageSwitch,
  LegalLinks,
  Logo,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { SignInPrompt } from '@/components/SignInPrompt';
import { useAppState } from '@/state/app';

export default function Account() {
  const { client, status, session, signOut } = useAuth();
  const { addresses } = useAppState();
  const t = useT();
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
    return <SignInPrompt title={t('account.title')} message={t('account.signInMessage')} />;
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
      r.ok ? { tone: 'success', text: t('account.saved') } : { tone: 'error', text: r.error },
    );
  }

  return (
    <Screen scroll>
      <Logo size={40} />
      <Card>
        <AppText variant="h3">{t('account.profile')}</AppText>
        {email ? <AppText muted>{email}</AppText> : null}
        {message ? <Alert tone={message.tone} message={message.text} /> : null}
        <TextField
          label={t('auth.fullName')}
          value={fullName}
          onChangeText={setFullName}
          autoComplete="name"
        />
        <TextField
          label={t('account.phone')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          hint={t('auth.phoneHint')}
        />
        <Button title={t('account.save')} onPress={save} loading={saving} />
      </Card>
      <Card>
        <AppText variant="h3">{t('account.addresses')}</AppText>
        <AppText muted>
          {addresses.length
            ? t('account.addressCount', { count: addresses.length })
            : t('account.noAddresses')}
        </AppText>
        <Button
          title={t('account.manageAddresses')}
          variant="secondary"
          onPress={() => router.push('/addresses')}
        />
      </Card>
      <Card>
        <AppText variant="h3">{t('account.help')}</AppText>
        <AppText muted>{t('account.helpBody')}</AppText>
        <Button
          title={t('account.contactSupport')}
          variant="secondary"
          onPress={() => router.push('/support')}
        />
      </Card>
      <Card>
        <LanguageSwitch />
      </Card>
      <Button title={t('common.signOut')} variant="ghost" onPress={signOut} />
      <Button
        title={t('account.deleteAccount')}
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
    </Screen>
  );
}
