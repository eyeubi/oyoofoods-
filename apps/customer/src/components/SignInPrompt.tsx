import { router } from 'expo-router';
import { Button, EmptyState, Screen, useT } from '@oyoo/ui';

export function SignInPrompt({ title, message }: { title: string; message: string }) {
  const t = useT();
  return (
    <Screen>
      <EmptyState title={title} message={message} />
      <Button title={t('auth.signIn')} onPress={() => router.push('/sign-in')} />
      <Button
        title={t('auth.createAccountLink')}
        variant="secondary"
        onPress={() => router.push('/sign-up')}
      />
    </Screen>
  );
}
