import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchMyProfile } from '@oyoo/api-client';
import { theme } from '@oyoo/theme';
import type { Profile } from '@oyoo/types';
import {
  ApprovalBadge,
  AppText,
  Button,
  Card,
  LanguageSwitch,
  LegalLinks,
  Screen,
  useAuth,
  useT,
} from '@oyoo/ui';
import { useRider } from '@/state/rider';

export default function Account() {
  const { client, access, signOut } = useAuth();
  const { profile: rider, refreshProfile, work, setOnline } = useRider();
  const t = useT();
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
        <AppText variant="h3">{profile?.full_name ?? t('app.label')}</AppText>
        <AppText muted>{profile?.email}</AppText>
        {profile?.phone ? <AppText muted>{profile.phone}</AppText> : null}
        <ApprovalBadge status={access?.rider_approval ?? 'pending'} />
        {rider && rider.rating_count > 0 ? (
          <AppText variant="bodyStrong" color={theme.colors.warning}>
            ★ {Number(rider.rating_avg).toFixed(1)}{' '}
            <AppText variant="caption" muted>
              {t('account.ratings', { count: rider.rating_count })}
            </AppText>
          </AppText>
        ) : null}
      </Card>
      <Card>
        <Link
          icon="bicycle-outline"
          title={t('nav.vehicle')}
          detail={
            rider?.vehicle_type
              ? `${t(`vehicle.${rider.vehicle_type}`)}${rider.vehicle_plate ? ` · ${rider.vehicle_plate}` : ''}`
              : t('account.notAdded')
          }
          onPress={() => router.push('/vehicle')}
        />
        <Link
          icon="document-text-outline"
          title={t('nav.documents')}
          detail={t('account.documentsHint')}
          onPress={() => router.push('/documents')}
        />
      </Card>
      <Card>
        <LanguageSwitch />
      </Card>
      <Button
        title={t('nav.support')}
        variant="secondary"
        onPress={() => router.push('/support')}
      />
      <Button
        title={t('nav.deleteAccount')}
        variant="ghost"
        onPress={() => router.push('/account-delete')}
      />
      <LegalLinks />
      <Button
        title={t('common.signOut')}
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
