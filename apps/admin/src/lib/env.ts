import { assertNoPublicSecrets, readPublicEnv, type PublicEnv } from '@oyoo/config';

export class MissingConfigError extends Error {}

export function getPublicEnv(): PublicEnv {
  assertNoPublicSecrets(process.env);
  const result = readPublicEnv({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    appEnv: process.env.NEXT_PUBLIC_APP_ENV,
  });
  if (!result.ok) {
    throw new MissingConfigError(
      `Missing admin configuration: ${result.missing.join(', ')}. See apps/admin/.env.example.`,
    );
  }
  return result.env;
}
