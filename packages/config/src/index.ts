import { z } from 'zod';

/**
 * Public configuration that is safe to ship inside mobile and browser bundles.
 * The Supabase anon key is public by design; RLS protects the data.
 * Never add service-role keys, payment secrets or webhook secrets here.
 */
export const publicEnvSchema = z.object({
  supabaseUrl: z.url(),
  supabaseAnonKey: z.string().min(20),
  appEnv: z.enum(['development', 'staging', 'production']).default('development'),
  googleMapsApiKey: z.string().optional(),
});
export type PublicEnv = z.infer<typeof publicEnvSchema>;

/** Server-only configuration (Edge Functions, admin server actions). */
export const serverEnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  PAYMENT_PROVIDER: z.enum(['none', 'sandbox', 'stripe']).default('none'),
  PAYMENT_WEBHOOK_SECRET: z.string().optional(),
  EXPO_ACCESS_TOKEN: z.string().optional(),
});
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type PublicEnvResult = { ok: true; env: PublicEnv } | { ok: false; missing: string[] };

/** Parses public env without throwing so apps can render a helpful setup screen. */
export function readPublicEnv(raw: Record<string, string | undefined>): PublicEnvResult {
  const parsed = publicEnvSchema.safeParse({
    supabaseUrl: raw.supabaseUrl || undefined,
    supabaseAnonKey: raw.supabaseAnonKey || undefined,
    appEnv: raw.appEnv || undefined,
    googleMapsApiKey: raw.googleMapsApiKey || undefined,
  });
  if (parsed.success) return { ok: true, env: parsed.data };
  return { ok: false, missing: parsed.error.issues.map((i) => i.path.join('.')) };
}

const SECRET_KEY_PATTERN = /(service_role|secret|private|webhook)/i;

/** Guards against accidentally exposing secrets through public env prefixes. */
export function assertNoPublicSecrets(env: Record<string, string | undefined>): void {
  const leaked = Object.keys(env).filter(
    (k) =>
      (k.startsWith('EXPO_PUBLIC_') || k.startsWith('NEXT_PUBLIC_')) && SECRET_KEY_PATTERN.test(k),
  );
  if (leaked.length > 0) {
    throw new Error(`Secret-looking variables must not use a public prefix: ${leaked.join(', ')}`);
  }
}
