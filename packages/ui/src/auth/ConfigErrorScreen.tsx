import { Screen } from '../components/Layout';
import { Logo } from '../components/Logo';
import { AppText } from '../components/AppText';
import { Alert } from '../components/States';

/** Rendered instead of the app when required public environment variables are missing. */
export function ConfigErrorScreen({ missing }: { missing: string[] }) {
  return (
    <Screen scroll>
      <Logo size={56} />
      <AppText variant="h2">Configuration needed</AppText>
      <Alert tone="warning" message={`Missing or invalid settings: ${missing.join(', ')}`} />
      <AppText muted>
        Copy .env.example to .env in this app&apos;s folder, set EXPO_PUBLIC_SUPABASE_URL and
        EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart the dev server. See docs/DEPLOYMENT.md.
      </AppText>
    </Screen>
  );
}
