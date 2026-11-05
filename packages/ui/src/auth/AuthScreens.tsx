import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Link } from 'expo-router';
import { requestPasswordReset, signIn, signUp } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Screen } from '../components/Layout';
import { Logo } from '../components/Logo';
import { Alert } from '../components/States';
import { TextField } from '../components/TextField';
import { useAuth } from './AuthProvider';
import { LegalLinks } from '../account/Account';
import { useT } from '../i18n/I18nProvider';

export interface AuthScreenProps {
  /** Shown under the logo, e.g. "Rider" or "Merchant". */
  appLabel?: string;
}

export function SignInScreen({ appLabel }: AuthScreenProps) {
  const { client, sessionExpired } = useAuth();
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await signIn(client, { email, password });
    setBusy(false);
    if (!r.ok) setError(r.error);
    // On success the auth listener switches the navigator to the signed-in stack.
  }

  return (
    <Screen scroll>
      <Logo size={72} subtitle={appLabel} />
      <AppText variant="h1">{t('auth.welcomeBack')}</AppText>
      {sessionExpired ? <Alert tone="info" message={t('auth.sessionExpired')} /> : null}
      {error ? <Alert message={error} /> : null}
      <TextField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextField
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <Button title={t('auth.signIn')} onPress={submit} loading={busy} testID="sign-in-submit" />
      <Link href="/forgot-password" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText color={theme.colors.primaryPressed}>{t('auth.forgot')}</AppText>
        </Pressable>
      </Link>
      <Link href="/sign-up" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText>
            {t('auth.newHere')}{' '}
            <AppText color={theme.colors.primaryPressed}>{t('auth.createAccountLink')}</AppText>
          </AppText>
        </Pressable>
      </Link>
    </Screen>
  );
}

export function SignUpScreen({
  appLabel,
  role,
  emailRedirectTo,
}: AuthScreenProps & { role: 'customer' | 'rider' | 'merchant'; emailRedirectTo?: string }) {
  const { client } = useAuth();
  const t = useT();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await signUp(
      client,
      { fullName, email, password, phone: phone.trim() || undefined, role },
      emailRedirectTo,
    );
    setBusy(false);
    if (!r.ok) setError(r.error);
    else if (r.data.needsEmailConfirmation) setDone(true);
  }

  if (done) {
    return (
      <Screen scroll>
        <Logo size={72} subtitle={appLabel} />
        <AppText variant="h2">{t('auth.checkEmail')}</AppText>
        <AppText muted>{t('auth.verificationSent', { email })}</AppText>
        <Link href="/sign-in" asChild>
          <Pressable accessibilityRole="link" style={styles.link}>
            <AppText color={theme.colors.primaryPressed}>{t('auth.backToSignIn')}</AppText>
          </Pressable>
        </Link>
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Logo size={56} subtitle={appLabel} />
      <AppText variant="h1">{t('auth.createTitle')}</AppText>
      {role !== 'customer' ? <Alert tone="info" message={t('auth.reviewNotice')} /> : null}
      {error ? <Alert message={error} /> : null}
      <TextField
        label={t('auth.fullName')}
        value={fullName}
        onChangeText={setFullName}
        autoComplete="name"
        textContentType="name"
      />
      <TextField
        label={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextField
        label={t('auth.phoneOptional')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        hint={t('auth.phoneHint')}
      />
      <TextField
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint={t('auth.passwordHint')}
      />
      <AppText variant="caption" muted center>
        {t('auth.agree')}
      </AppText>
      <LegalLinks compact />
      <Button
        title={t('auth.createAccount')}
        onPress={submit}
        loading={busy}
        testID="sign-up-submit"
      />
      <Link href="/sign-in" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText>
            {t('auth.haveAccount')}{' '}
            <AppText color={theme.colors.primaryPressed}>{t('auth.signIn')}</AppText>
          </AppText>
        </Pressable>
      </Link>
    </Screen>
  );
}

export function ForgotPasswordScreen({ redirectTo }: { redirectTo?: string }) {
  const { client } = useAuth();
  const t = useT();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await requestPasswordReset(client, email, redirectTo);
    setBusy(false);
    if (r.ok) setSent(true);
    else setError(r.error);
  }

  return (
    <Screen scroll>
      <AppText variant="h1">{t('auth.resetTitle')}</AppText>
      {sent ? (
        <Alert tone="success" message={t('auth.resetSent')} />
      ) : (
        <>
          <AppText muted>{t('auth.resetIntro')}</AppText>
          {error ? <Alert message={error} /> : null}
          <TextField
            label={t('auth.email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Button title={t('auth.sendReset')} onPress={submit} loading={busy} />
        </>
      )}
      <Link href="/sign-in" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText color={theme.colors.primaryPressed}>{t('auth.backToSignIn')}</AppText>
        </Pressable>
      </Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: theme.minTouchTarget, justifyContent: 'center', alignItems: 'center' },
});
