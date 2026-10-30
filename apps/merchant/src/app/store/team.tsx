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
} from '@oyoo/ui';
import { useCurrentStore } from '@/state/merchant';

const ROLE_HELP = {
  manager: 'Can edit the menu, store settings and see sales.',
  staff: 'Can see and process orders only.',
} as const;

export default function Team() {
  const { client, session } = useAuth();
  const { store } = useCurrentStore();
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
        <Alert tone="info" message="Only the store owner can manage the team." />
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
      text: `Invitation saved. Ask them to sign in to Oyoo Merchant with ${email.trim()} to accept it (valid 7 days).`,
    });
    setEmail('');
    await load();
  }

  function confirmRemove(m: TeamMember) {
    NativeAlert.alert(
      'Remove team member?',
      `${m.full_name ?? m.email} will lose access to ${store.name}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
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
        <AppText variant="h3">Invite someone</AppText>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Row>
          <Chip label="Staff" selected={role === 'staff'} onPress={() => setRole('staff')} />
          <Chip label="Manager" selected={role === 'manager'} onPress={() => setRole('manager')} />
        </Row>
        <AppText variant="caption" muted>
          {ROLE_HELP[role]}
        </AppText>
        <Button
          title="Send invitation"
          onPress={invite}
          loading={busy}
          disabled={!email.includes('@')}
        />
      </Card>

      <AppText variant="h3">Team</AppText>
      {members.map((m) => (
        <Card key={m.user_id}>
          <AppText variant="bodyStrong">{m.full_name ?? m.email ?? 'Team member'}</AppText>
          <AppText variant="caption" muted>
            {m.email}
          </AppText>
          <Badge label={m.role} tone={m.role === 'owner' ? 'brand' : 'neutral'} />
          {m.role !== 'owner' && m.user_id !== session?.user.id ? (
            <Row>
              <Chip
                label={m.role === 'manager' ? 'Make staff' : 'Make manager'}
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
              <Chip label="Remove" onPress={() => confirmRemove(m)} />
            </Row>
          ) : null}
        </Card>
      ))}

      {invites.length ? <AppText variant="h3">Pending invitations</AppText> : null}
      {invites.map((i) => (
        <Card key={i.id}>
          <View style={{ gap: theme.spacing.xs }}>
            <AppText variant="bodyStrong">{i.email}</AppText>
            <AppText variant="caption" muted>
              {i.role} · expires {new Date(i.expires_at).toLocaleDateString()}
            </AppText>
          </View>
          <Button
            title="Cancel invitation"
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
