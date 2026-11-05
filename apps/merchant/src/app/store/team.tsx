import { useCallback, useEffect, useState } from 'react';
import { Alert as NativeAlert, View } from 'react-native';
import {
  getTeam,
  inviteTeamMember,
  revokeInvitation,
  updateTeamMember,
  type StoreInvitation,
  type TeamMember,
} from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import {
  Alert,
  AppText,
  Badge,
  Button,
  Card,
  Chip,
  Row,
  Screen,
  TextField,
  useAuth,
  useT,
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

export default function Team() {
  const { client, session } = useAuth();
  const { store } = useCurrentStore();
  const t = useT();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<StoreInvitation[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'manager' | 'staff'>('staff');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const isOwner = store.role === 'owner';

  const load = useCallback(async () => {
    if (!isOwner) return;
    const r = await getTeam(client, store.id);
    if (r.ok) {
      setMembers(r.data.members);
      setInvites(r.data.invitations);
    } else setMessage({ tone: 'error', text: r.error });
  }, [client, store.id, isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isOwner) {
    return (
      <Screen>
        <Alert tone="info" message={t('team.ownerOnly')} />
      </Screen>
    );
  }

  async function invite() {
    setBusy(true);
    setMessage(null);
    const r = await inviteTeamMember(client, { storeId: store.id, email, role });
    setBusy(false);
    if (!r.ok) {
      setMessage({ tone: 'error', text: r.error });
      return;
    }
    setMessage({
      tone: 'success',
      text: t('team.invited', { email: email.trim() }),
    });
    setEmail('');
    await load();
  }

  function confirmRemove(m: TeamMember) {
    NativeAlert.alert(
      t('team.removeTitle'),
      t('team.removeBody', { name: m.full_name ?? m.email ?? t('team.member'), store: store.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.remove'),
          style: 'destructive',
          onPress: async () => {
            const r = await updateTeamMember(client, {
              storeId: store.id,
              userId: m.user_id,
              role: null,
            });
            if (!r.ok) setMessage({ tone: 'error', text: r.error });
            await load();
          },
        },
      ],
    );
  }

  return (
    <Screen scroll>
      {message ? <Alert tone={message.tone} message={message.text} /> : null}
      <Card>
        <AppText variant="h3">{t('team.inviteTitle')}</AppText>
        <TextField
          label={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Row>
          <Chip
            label={t('role.staff')}
            selected={role === 'staff'}
            onPress={() => setRole('staff')}
          />
          <Chip
            label={t('role.manager')}
            selected={role === 'manager'}
            onPress={() => setRole('manager')}
          />
        </Row>
        <AppText variant="caption" muted>
          {t(`team.help.${role}`)}
        </AppText>
        <Button
          title={t('team.send')}
          onPress={invite}
          loading={busy}
          disabled={!email.includes('@')}
        />
      </Card>

      <AppText variant="h3">{t('nav.team')}</AppText>
      {members.map((m) => (
        <Card key={m.user_id}>
          <AppText variant="bodyStrong">{m.full_name ?? m.email ?? t('team.member')}</AppText>
          <AppText variant="caption" muted>
            {m.email}
          </AppText>
          <Badge label={t(`role.${m.role}`)} tone={m.role === 'owner' ? 'brand' : 'neutral'} />
          {m.role !== 'owner' && m.user_id !== session?.user.id ? (
            <Row>
              <Chip
                label={m.role === 'manager' ? t('team.makeStaff') : t('team.makeManager')}
                onPress={async () => {
                  const r = await updateTeamMember(client, {
                    storeId: store.id,
                    userId: m.user_id,
                    role: m.role === 'manager' ? 'staff' : 'manager',
                  });
                  if (!r.ok) setMessage({ tone: 'error', text: r.error });
                  await load();
                }}
              />
              <Chip label={t('common.remove')} onPress={() => confirmRemove(m)} />
            </Row>
          ) : null}
        </Card>
      ))}

      {invites.length ? <AppText variant="h3">{t('team.pending')}</AppText> : null}
      {invites.map((i) => (
        <Card key={i.id}>
          <View style={{ gap: theme.spacing.xs }}>
            <AppText variant="bodyStrong">{i.email}</AppText>
            <AppText variant="caption" muted>
              {t('team.inviteMeta', {
                role: t(`role.${i.role}`),
                date: new Date(i.expires_at).toLocaleDateString(),
              })}
            </AppText>
          </View>
          <Button
            title={t('team.cancelInvite')}
            variant="ghost"
            onPress={async () => {
              const r = await revokeInvitation(client, i.id);
              if (!r.ok) setMessage({ tone: 'error', text: r.error });
              await load();
            }}
          />
        </Card>
      ))}
    </Screen>
  );
}
