'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface EnrollState {
  error: string | null;
  factorId: string | null;
  qrCode: string | null;
  secret: string | null;
}

/** Starts TOTP enrolment: returns a QR code (SVG data URL) and the secret for manual entry. */
export async function startEnrollment(_prev: EnrollState, _form: FormData): Promise<EnrollState> {
  const supabase = await createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) redirect('/login');
  // Remove abandoned, never-verified factors so enrolment can be restarted.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `Oyoo admin ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) {
    return {
      error: error?.message ?? 'Could not start setup',
      factorId: null,
      qrCode: null,
      secret: null,
    };
  }
  return { error: null, factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export interface VerifyState {
  error: string | null;
}

/** Verifies a 6-digit code for a factor (first-time setup or sign-in) and upgrades the session. */
export async function verifyCode(_prev: VerifyState, form: FormData): Promise<VerifyState> {
  const code = String(form.get('code') ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code))
    return { error: 'Enter the 6-digit code from your authenticator app.' };
  const supabase = await createSupabaseServerClient();
  let factorId = String(form.get('factorId') ?? '');
  if (!factorId) {
    const { data } = await supabase.auth.mfa.listFactors();
    factorId = data?.totp.find((f) => f.status === 'verified')?.id ?? '';
  }
  if (!factorId) return { error: 'No authenticator is set up for this account.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { error: 'That code is not correct or has expired. Try the current code.' };
  redirect('/dashboard');
}
