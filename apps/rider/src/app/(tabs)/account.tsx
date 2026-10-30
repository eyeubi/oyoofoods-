import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchMyProfile } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import type { Profile } from '@oyoo/types';
import { ApprovalBadge, AppText, Button, Card, LegalLinks, Screen, useAuth } from '@oyoo/ui';
import { useRider } from '@/state/rider';

export default function Account() {
  const { client, access, signOut } = useAuth();
  const { profile: rider, refreshProfile, work, setOnline } = useRider();
  const [profile, setProfile] = useState<Profile | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
      void fetchMyProfile(client).then((r) => r.ok && setProfile(r.data));
    }, [client, refreshProfile]),
  );

  return (
    <Screen scroll>
      <Card>
        <AppText variant="h3">{profile?.full_name ?? 'Rider'}</AppText>
        <AppText muted>{profile?.email}</AppText>
        {profile?.phone ? <AppText muted>{profile.phone}</AppText> : null}
        <ApprovalBadge status={access?.rider_approval ?? 'pending'} />
        {rider && rider.rating_count > 0 ? (
          <AppText variant="bodyStrong" color={theme.colors.warning}>
            ★ {Number(rider.rating_avg).toFixed(1)}{' '}
            <AppText variant="caption" muted>
              from {rider.rating_count} customer rating{rider.rating_count === 1 ? '' : 's'}
            </AppText>
          </AppText>
        ) : null}
      </Card>
      <Card>
        <Link
          icon="bicycle-outline"
          title="Vehicle details"
          detail={
            rider?.vehicle_type
              ? `${rider.vehicle_type.replace('_', ' ')}${rider.vehicle_plate ? ` · ${rider.vehicle_plate}` : ''}`
              : 'Not added yet'
          }
          onPress={() => router.push('/vehicle')}
        />
        <Link
          icon="document-text-outline"
          title="Documents"
          detail="ID, licence and vehicle papers"
          onPress={() => router.push('/documents')}
        />
      </Card>
      <Button title="Help & support" variant="secondary" onPress={() => router.push('/support')} />
      <Button
        title="Delete account"
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
      <Button
        title="Sign out"
        variant="ghost"
        onPress={async () => {
          // Stop receiving offers before leaving; an active delivery stays assigned.
          if (work?.is_online) await setOnline(false);
          await signOut();
        }}
      />
    </Screen>
  );
}

function Link({
  icon,
  title,
  detail,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={24} color={theme.colors.textMuted} />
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
  link: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: 56 },
});
