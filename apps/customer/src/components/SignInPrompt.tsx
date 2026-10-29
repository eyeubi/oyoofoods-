import { router } from 'expo-router';
import { Button, EmptyState, Screen } from '@oyoo/ui';

export function SignInPrompt({ title, message }: { title: string; message: string }) {
  return (
    <Screen>
      <EmptyState title={title} message={message} />
      <Button title="Sign in" onPress={() => router.push('/sign-in')} />
      <Button
        title="Create an account"
        variant="secondary"
        onPress={() => router.push('/sign-up')}
      />
    </Screen>
  );
}
