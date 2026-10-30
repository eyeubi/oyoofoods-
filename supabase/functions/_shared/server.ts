// Deno-only helpers for Edge Functions: configuration, responses and Supabase clients.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { parseEnvironment, type SafepayEnvironment } from './safepay.ts';

export interface PaymentConfig {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  environment: SafepayEnvironment;
  apiKey: string;
  v1Secret: string;
  webhookSecret: string;
  returnUrlPrefixes: string;
}

/** Reads secrets set with `supabase secrets set`. Missing values fail closed. */
export function paymentConfig(): PaymentConfig {
  const get = (name: string) => Deno.env.get(name) ?? '';
  const config = {
    supabaseUrl: get('SUPABASE_URL'),
    anonKey: get('SUPABASE_ANON_KEY'),
    serviceRoleKey: get('SUPABASE_SERVICE_ROLE_KEY'),
    environment: parseEnvironment(Deno.env.get('SAFEPAY_ENVIRONMENT')),
    apiKey: get('SAFEPAY_API_KEY'),
    v1Secret: get('SAFEPAY_V1_SECRET'),
    webhookSecret: get('SAFEPAY_WEBHOOK_SECRET'),
    returnUrlPrefixes: Deno.env.get('PAYMENT_RETURN_URL_PREFIXES') ?? 'oyoo-customer://',
  };
  const missing = Object.entries(config)
    .filter(([, v]) => v === '')
    .map(([k]) => k);
  if (missing.length) throw new Error(`Payment configuration missing: ${missing.join(', ')}`);
  return config;
}

/** Service-role client. Never exposed to callers; used only for the payment_* RPCs. */
export function serviceClient(config: PaymentConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}

/** Logs without secrets or personal data: only the event name and a few safe fields. */
export function log(event: string, fields: Record<string, unknown> = {}): void {
  console.warn(JSON.stringify({ event, ...fields }));
}
