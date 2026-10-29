import * as Linking from 'expo-linking';
import { ForgotPasswordScreen } from '@oyoo/ui';

export default function ForgotPassword() {
  return <ForgotPasswordScreen redirectTo={Linking.createURL('/sign-in')} />;
}
