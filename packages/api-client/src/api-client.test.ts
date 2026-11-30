import { describe, expect, it, vi } from 'vitest';
import { itemDealPrice, signIn, signUp, toErrorMessage, type OyooClient } from './index';

function fakeClient(overrides: Partial<Record<string, unknown>> = {}) {
  const auth = {
    signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ data: {}, error: null }),
    ...overrides,
  };
  return { client: { auth } as unknown as OyooClient, auth };
}

describe('api-client auth', () => {
  it('validates input before calling Supabase', async () => {
    const { client, auth } = fakeClient();
    const r = await signIn(client, { email: 'not-an-email', password: 'x' });
    expect(r.ok).toBe(false);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('sends the requested role as metadata and reports pending email confirmation', async () => {
    const { client, auth } = fakeClient();
    const r = await signUp(client, {
      fullName: 'Rae Rider',
      email: 'rae@example.com',
      password: 'secret123',
      role: 'rider',
    });
    expect(r).toEqual({ ok: true, data: { needsEmailConfirmation: true } });
    expect(auth.signUp.mock.calls[0]![0].options.data.requested_role).toBe('rider');
  });

  it('maps provider errors to friendly messages', () => {
    expect(toErrorMessage(new Error('Invalid login credentials'))).toBe(
      'Incorrect email or password.',
    );
    expect(toErrorMessage(new Error('JWT expired'))).toMatch(/session has expired/);
    expect(toErrorMessage(null)).toMatch(/Something went wrong/);
    // Item discounts round to whole rupees like the server (Rs 1,199 at 30 % → Rs 839).
    expect(itemDealPrice(119900, 3000)).toBe(83900);
    expect(itemDealPrice(1000, 2500)).toBe(800);
    expect(itemDealPrice(1000, null)).toBe(1000);
    // expo/fetch on Android when the phone briefly loses its connection.
    expect(
      toErrorMessage(
        new Error(
          'fetch failed: java.net.UnknownHostException: Unable to resolve host "x.supabase.co": No address associated with hostname',
        ),
      ),
    ).toMatch(/Network error/);
  });
});
