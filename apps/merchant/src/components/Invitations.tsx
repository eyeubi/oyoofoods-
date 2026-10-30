import { useCallback, useEffect, useState } from 'react';
import { acceptInvitation, listMyInvitations, type MyInvitation } from '@oyoo/api-client';
import { Alert, AppText, Button, Card, useAuth } from '@oyoo/ui';
import { useMerchant } from '@/state/merchant';

/** Invitations to join an existing restaurant's team, for the signed-in email address. */
export function Invitations() {
  const { client, refreshAccess } = useAuth();
  const { refresh, selectStore } = useMerchant();
  const [invites, setInvites] = useState<MyInvitation[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await listMyInvitations(client);
    if (r.ok) setInvites(r.data);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!invites.length) return null;

  async function accept(id: string) {
    setBusy(id);
    setError(null);
    const r = await acceptInvitation(client, id);
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      await load();
      return;
    }
    await refreshAccess();
    await refresh();
    selectStore(r.data);
  }

  return (
    <>
      {error ? <Alert message={error} /> : null}
      {invites.map((i) => (
        <Card key={i.id}>
          <AppText variant="h3">Join {i.store_name}</AppText>
          <AppText muted>
            You have been invited as {i.role}. Accept to see this restaurant&apos;s orders.
          </AppText>
          <Button
            title="Accept invitation"
            onPress={() => void accept(i.id)}
            loading={busy === i.id}
          />
        </Card>
      ))}
    </>
  );
}
