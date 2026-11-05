import * as Linking from 'expo-linking';
import { SignUpScreen, useT } from '@oyoo/ui';

export default function SignUp() {
  const t = useT();
  return (
    <SignUpScreen
      appLabel={t('app.label')}
      role="merchant"
      emailRedirectTo={Linking.createURL('/sign-in')}
    />
  );
}
