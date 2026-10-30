import { unregisterPushToken, type OyooClient } from '@oyoo/api-client';

// The push token registered by this app session, so sign-out can remove it while still
// authenticated (otherwise the next person to use the phone would keep receiving alerts).
let currentToken: string | null = null;

export function setCurrentPushToken(token: string | null): void {
  currentToken = token;
}

export async function forgetCurrentPushToken(client: OyooClient): Promise<void> {
  if (!currentToken) return;
  const token = currentToken;
  currentToken = null;
  await unregisterPushToken(client, token).catch(() => undefined);
}
