import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { reportClientError, type ClientErrorReport, type OyooClient } from '@oyoo/api-client';
import { useAuth } from '../auth/AuthProvider';
import { ErrorState } from '../components/States';
import { useT } from '../i18n/I18nProvider';

function ScreenError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return <ErrorState message={t('error.screen')} onRetry={onRetry} />;
}

type App = ClientErrorReport['app'];

interface ErrorUtilsShape {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

const appVersion = Constants.expoConfig?.version ?? null;

function send(client: OyooClient, app: App, error: unknown, context: Record<string, unknown>) {
  const e = error instanceof Error ? error : new Error(String(error));
  void reportClientError(client, {
    app,
    message: e.message,
    stack: e.stack ?? null,
    context,
    platform: Platform.OS,
    appVersion,
  });
}

class Boundary extends Component<
  { onError: (error: Error, info: ErrorInfo) => void; children: ReactNode },
  { error: Error | null }
> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError(error, info);
  }

  override render() {
    if (this.state.error) {
      return <ScreenError onRetry={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}

/**
 * Reports render errors (with a "Try again" screen instead of a blank app) and uncaught JS
 * errors to `client_errors`, which admins see under Errors. Messages are capped server-side and
 * rate-limited; do not put personal data in error messages.
 */
export function ErrorReporter({ app, children }: { app: App; children: ReactNode }) {
  const { client } = useAuth();

  useEffect(() => {
    const utils = (globalThis as { ErrorUtils?: ErrorUtilsShape }).ErrorUtils;
    if (!utils) return;
    const previous = utils.getGlobalHandler();
    utils.setGlobalHandler((error, isFatal) => {
      send(client, app, error, { kind: 'uncaught', fatal: Boolean(isFatal) });
      previous(error, isFatal);
    });
    return () => utils.setGlobalHandler(previous);
  }, [client, app]);

  return (
    <Boundary
      onError={(error, info) =>
        send(client, app, error, {
          kind: 'render',
          component:
            info.componentStack
              ?.split('\n')
              .find((l) => l.trim())
              ?.trim() ?? null,
        })
      }
    >
      {children}
    </Boundary>
  );
}
