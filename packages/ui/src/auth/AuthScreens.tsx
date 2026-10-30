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

export interface AuthScreenProps {
  /** Shown under the logo, e.g. "Rider" or "Merchant". */
  appLabel?: string;
}

export function SignInScreen({ appLabel }: AuthScreenProps) {
  const { client, sessionExpired } = useAuth();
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
      <AppText variant="h1">Welcome back</AppText>
      {sessionExpired ? (
        <Alert tone="info" message="Your session has expired. Please sign in again." />
      ) : null}
      {error ? <Alert message={error} /> : null}
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextField
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <Button title="Sign in" onPress={submit} loading={busy} testID="sign-in-submit" />
      <Link href="/forgot-password" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText color={theme.colors.primaryPressed}>Forgot your password?</AppText>
        </Pressable>
      </Link>
      <Link href="/sign-up" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText>
            New to Oyoo Foods?{' '}
            <AppText color={theme.colors.primaryPressed}>Create an account</AppText>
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
        <AppText variant="h2">Check your email</AppText>
        <AppText muted>
          We sent a verification link to {email}. Open it on this device, then sign in.
        </AppText>
        <Link href="/sign-in" asChild>
          <Pressable accessibilityRole="link" style={styles.link}>
            <AppText color={theme.colors.primaryPressed}>Back to sign in</AppText>
          </Pressable>
        </Link>
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Logo size={56} subtitle={appLabel} />
      <AppText variant="h1">Create your account</AppText>
      {role !== 'customer' ? (
        <Alert
          tone="info"
          message="New rider and merchant accounts are reviewed by our team before they can go live."
        />
      ) : null}
      {error ? <Alert message={error} /> : null}
      <TextField
        label="Full name"
        value={fullName}
        onChangeText={setFullName}
        autoComplete="name"
        textContentType="name"
      />
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextField
        label="Phone (optional)"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        hint="International format, e.g. +14155550123"
      />
      <TextField
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint="At least 8 characters with a letter and a number"
      />
      <AppText variant="caption" muted center>
        By creating an account you agree to our terms and privacy policy.
      </AppText>
      <LegalLinks compact />
      <Button title="Create account" onPress={submit} loading={busy} testID="sign-up-submit" />
      <Link href="/sign-in" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText>
            Already have an account? <AppText color={theme.colors.primaryPressed}>Sign in</AppText>
          </AppText>
        </Pressable>
      </Link>
    </Screen>
  );
}

export function ForgotPasswordScreen({ redirectTo }: { redirectTo?: string }) {
  const { client } = useAuth();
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
      <AppText variant="h1">Reset password</AppText>
      {sent ? (
        <Alert
          tone="success"
          message="If an account exists for that email, a reset link is on its way."
        />
      ) : (
        <>
          <AppText muted>Enter your account email and we&apos;ll send you a reset link.</AppText>
          {error ? <Alert message={error} /> : null}
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Button title="Send reset link" onPress={submit} loading={busy} />
        </>
      )}
      <Link href="/sign-in" asChild>
        <Pressable accessibilityRole="link" style={styles.link}>
          <AppText color={theme.colors.primaryPressed}>Back to sign in</AppText>
        </Pressable>
      </Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: theme.minTouchTarget, justifyContent: 'center', alignItems: 'center' },
});
