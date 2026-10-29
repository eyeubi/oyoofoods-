import { ApprovalBadge, AppText, Button, Card, Logo, Screen, useAuth } from '@oyoo/ui';

/** Phase 1 home: shows the rider's approval state from the database. Deliveries arrive in Phase 4. */
export default function RiderHome() {
  const { access, refreshAccess, signOut } = useAuth();
  const approval = access?.rider_approval ?? 'pending';

  return (
    <Screen scroll>
      <Logo size={48} subtitle="Rider" />
      <Card>
        <AppText variant="h3">Account review</AppText>
        <ApprovalBadge status={approval} />
        <AppText muted>
          {approval === 'approved'
            ? 'You are approved to deliver with Oyoo Foods. Going online and accepting deliveries arrive in the next release.'
            : approval === 'pending'
              ? 'Our team is reviewing your application. Document upload arrives in the next release.'
              : 'Your rider account is not active. Please contact Oyoo Foods support.'}
        </AppText>
        <Button title="Refresh status" variant="secondary" onPress={refreshAccess} />
      </Card>
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Screen>
  );
}
