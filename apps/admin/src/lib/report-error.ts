'use server';

import { createSupabaseServerClient } from './supabase/server';

/**
 * Records an admin-dashboard error (from the error boundary) in client_errors. Uses the signed-in
 * admin's session; the RPC itself is rate-limited and caps message sizes.
 */
export async function reportAdminError(message: string, digest: string | null, path: string) {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.rpc('report_client_error', {
      p_app: 'admin',
      p_message: message.slice(0, 1000),
      p_stack: null,
      p_context: { digest, path: path.slice(0, 200) },
      p_platform: 'web',
      p_app_version: null,
    });
  } catch {
    // Reporting must never throw.
  }
}
