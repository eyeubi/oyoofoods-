import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { listMyDocuments } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import { ApprovalBadge, AppText, Button, Card, LegalLinks, Logo, Screen, useAuth } from '@oyoo/ui';
import { useRider } from '@/state/rider';

/** Shown until an admin approves the rider: vehicle details, documents and review status. */
export default function Onboarding() {
  const { client, access, refreshAccess, signOut } = useAuth();
  const { profile, refreshProfile } = useRider();
  const [docCount, setDocCount] = useState(0);
  const [checking, setChecking] = useState(false);
  const approval = access?.rider_approval ?? 'pending';

  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
      void listMyDocuments(client, null).then((r) => r.ok && setDocCount(r.data.length));
    }, [client, refreshProfile]),
  );

  const blocked = approval === 'rejected' || approval === 'suspended';

  return (
    <Screen scroll>
      <Logo size={48} subtitle="Rider" />
      <Card>
        <AppText variant="h3">Application status</AppText>
        <ApprovalBadge status={approval} />
        <AppText muted>
          {blocked
            ? 'Your rider account is not active. Please contact Oyoo Foods support.'
            : 'Complete the steps below. Our team reviews new riders, usually within one working day.'}
        </AppText>
        {profile?.approval_note ? (
          <AppText variant="caption" muted>
            Note from our team: {profile.approval_note}
          </AppText>
        ) : null}
      </Card>

      {blocked ? null : (
        <Card>
          <StepRow
            done={Boolean(profile?.vehicle_type)}
            title="Vehicle details"
            detail={
              profile?.vehicle_type
                ? `${profile.vehicle_type.replace('_', ' ')}${profile.vehicle_plate ? ` · ${profile.vehicle_plate}` : ''}`
                : 'Tell us how you deliver'
            }
            onPress={() => router.push('/vehicle')}
          />
          <StepRow
            done={docCount >= 2}
            title="Identity documents"
            detail={
              docCount ? `${docCount} uploaded` : 'National ID and driving licence (if you drive)'
            }
            onPress={() => router.push('/documents')}
          />
        </Card>
      )}

      <Button
        title="Check approval status"
        variant="secondary"
        loading={checking}
        onPress={async () => {
          setChecking(true);
          await refreshAccess();
          setChecking(false);
        }}
      />
      <Button title="Sign out" variant="ghost" onPress={signOut} />
      <Button title="Help & support" variant="secondary" onPress={() => router.push('/support')} />
      <Button
        title="Delete account"
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
    </Screen>
  );
}

function StepRow({
  done,
  title,
  detail,
  onPress,
}: {
  done: boolean;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${done ? 'done' : 'to do'}`}
      style={({ pressed }) => [styles.step, pressed && { opacity: 0.6 }]}
    >
      <Ionicons
        name={done ? 'checkmark-circle' : 'ellipse-outline'}
        size={26}
        color={done ? theme.colors.success : theme.colors.textMuted}
      />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" muted>
          {detail}
        </AppText>
      </View>
      <Ionicons name="chevron-forward" size={20} color={theme.colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: 56,
  },
});
