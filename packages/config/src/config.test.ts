import { describe, expect, it } from 'vitest';
import { assertNoPublicSecrets, readPublicEnv } from './index';

describe('config', () => {
  it('reports missing public env instead of throwing', () => {
    const r = readPublicEnv({ supabaseUrl: '', supabaseAnonKey: undefined });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(['supabaseUrl', 'supabaseAnonKey']);
  });

  it('accepts valid public env', () => {
    const r = readPublicEnv({
      supabaseUrl: 'https://abc.supabase.co',
      supabaseAnonKey: 'x'.repeat(40),
    });
    expect(r.ok).toBe(true);
  });

  it('blocks secrets behind public prefixes', () => {
    expect(() => assertNoPublicSecrets({ EXPO_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'x' })).toThrow();
    expect(() => assertNoPublicSecrets({ NEXT_PUBLIC_WEBHOOK_SECRET: 'x' })).toThrow();
    expect(() => assertNoPublicSecrets({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'x' })).not.toThrow();
  });
});
