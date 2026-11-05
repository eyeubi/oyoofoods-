import { SignInScreen, useT } from '@oyoo/ui';

export default function SignIn() {
  const t = useT();
  return <SignInScreen appLabel={t('auth.tagline')} />;
}
