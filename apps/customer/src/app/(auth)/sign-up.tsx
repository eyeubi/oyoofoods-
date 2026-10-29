import * as Linking from 'expo-linking';
import { SignUpScreen } from '@oyoo/ui';

export default function SignUp() {
  return <SignUpScreen role="customer" emailRedirectTo={Linking.createURL('/sign-in')} />;
}
