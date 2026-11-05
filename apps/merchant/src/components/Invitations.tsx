import { useCallback, useEffect, useState } from 'react';
import { acceptInvitation, listMyInvitations, type MyInvitation } from '@oyoo/api-client';
import { Alert, AppText, Button, Card, useAuth, useT } from '@oyoo/ui';
import { useMerchant } from '@/state/merchant';

/** Invitations to join an existing restaurant's team, for the signed-in email address. */
export function Invitations() {
  const { client, refreshAccess } = useAuth();
  const { refresh, selectStore } = useMerchant();
  const t = useT();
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
          <AppText variant="h3">{t('invite.join', { store: i.store_name })}</AppText>
          <AppText muted>{t('invite.body', { role: t(`role.${i.role}`) })}</AppText>
          <Button
            title={t('invite.accept')}
            onPress={() => void accept(i.id)}
            loading={busy === i.id}
          />
        </Card>
      ))}
    </>
  );
}
