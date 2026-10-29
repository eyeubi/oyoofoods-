import type { ReactNode } from 'react';
import type { AppRole } from '@oyoo/types';
import { Button } from '../components/Button';
import { Screen } from '../components/Layout';
import { Logo } from '../components/Logo';
import { AppText } from '../components/AppText';
import { ErrorState, LoadingState } from '../components/States';
import { useAuth } from './AuthProvider';

/**
 * Shows the app only to accounts holding `role` with an active status.
 * This is a UX guard; every query and RPC is independently authorized by the database.
 */
export function AccessGate({
  role,
  children,
  onMissingRole,
}: {
  role: AppRole;
  children: ReactNode;
  /** Optional fix-up for accounts without the role (e.g. customer app adds the customer role). */
  onMissingRole?: { label: string; run: () => Promise<void> };
}) {
  const { access, accessError, refreshAccess, signOut } = useAuth();

  if (accessError) return <ErrorState message={accessError} onRetry={refreshAccess} />;
  if (!access) return <LoadingState label="Checking your account…" />;

  if (access.status !== 'active') {
    return (
      <Blocked title="Account unavailable" signOut={signOut}>
        This account has been {access.status}. Please contact Oyoo Foods support if you believe this
        is a mistake.
      </Blocked>
    );
  }

  if (!access.roles.includes(role)) {
    return (
      <Blocked
        title="Wrong app for this account"
        signOut={signOut}
        action={
          onMissingRole ? (
            <Button
              title={onMissingRole.label}
              onPress={async () => {
                await onMissingRole.run();
                await refreshAccess();
              }}
            />
          ) : null
        }
      >
        This account isn&apos;t registered as a {role}.
        {onMissingRole
          ? ''
          : ' Sign in with a different account or download the matching Oyoo Foods app.'}
      </Blocked>
    );
  }

  return <>{children}</>;
}

function Blocked({
  title,
  children,
  signOut,
  action,
}: {
  title: string;
  children: ReactNode;
  signOut: () => Promise<void>;
  action?: ReactNode;
}) {
  return (
    <Screen>
      <Logo size={56} />
      <AppText variant="h2">{title}</AppText>
      <AppText muted>{children}</AppText>
      {action}
      <Button title="Sign out" variant="secondary" onPress={signOut} />
    </Screen>
  );
}
