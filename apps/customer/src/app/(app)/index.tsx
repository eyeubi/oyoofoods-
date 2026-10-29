import { useCallback, useEffect, useState } from 'react';
import { fetchMyProfile } from '@oyoo/api-client';
import type { Profile } from '@oyoo/types';
import { AppText, Button, Card, ErrorState, LoadingState, Logo, Screen, useAuth } from '@oyoo/ui';

/** Phase 1 home: proves an authenticated, RLS-scoped round trip. Discovery arrives in Phase 2. */
export default function Home() {
  const { client, signOut } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await fetchMyProfile(client);
    if (r.ok) setProfile(r.data);
    else setError(r.error);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!profile) return <LoadingState />;

  return (
    <Screen scroll>
      <Logo size={48} />
      <Card>
        <AppText variant="h3">Hi {profile.full_name ?? 'there'} 👋</AppText>
        <AppText muted>Signed in as {profile.email}</AppText>
        <AppText muted>Restaurant discovery and ordering are coming in the next release.</AppText>
      </Card>
      <Button title="Sign out" variant="secondary" onPress={signOut} />
    </Screen>
  );
}
