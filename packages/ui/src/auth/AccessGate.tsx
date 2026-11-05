import type { ReactNode } from 'react';
import type { AppRole } from '@oyoo/types';
import { Button } from '../components/Button';
import { Screen } from '../components/Layout';
import { Logo } from '../components/Logo';
import { AppText } from '../components/AppText';
import { ErrorState, LoadingState } from '../components/States';
import { useAuth } from './AuthProvider';
import { useT } from '../i18n/I18nProvider';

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
  const t = useT();

  if (accessError) return <ErrorState message={accessError} onRetry={refreshAccess} />;
  if (!access) return <LoadingState label={t('access.checking')} />;

  if (access.status !== 'active') {
    return (
      <Blocked title={t('access.unavailable')} signOut={signOut}>
        {t('access.unavailableBody', { status: t(`access.status.${access.status}`) })}
      </Blocked>
    );
  }

  if (!access.roles.includes(role)) {
    return (
      <Blocked
        title={t('access.wrongApp')}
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
        {t(`access.notRegistered.${role}`)}
        {onMissingRole ? '' : ` ${t('access.otherApp')}`}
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
  const t = useT();
  return (
    <Screen>
      <Logo size={56} />
      <AppText variant="h2">{title}</AppText>
      <AppText muted>{children}</AppText>
      {action}
      <Button title={t('common.signOut')} variant="secondary" onPress={signOut} />
    </Screen>
  );
}
