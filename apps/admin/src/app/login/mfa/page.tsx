import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getMfaStatus } from '@/lib/mfa';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { logout } from '../actions';
import { ChallengeForm, EnrollForm } from './MfaForms';

export const metadata: Metadata = { title: 'Two-step verification' };
export const dynamic = 'force-dynamic';

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect('/login');
  const { setup } = await searchParams;
  const mfa = await getMfaStatus(supabase);
  if (mfa.verified && !setup) redirect('/dashboard');

  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div className="brand">
          <img src="/oyoo-mark.svg" alt="" width={40} height={40} />
          Oyoo Foods Admin
        </div>
        <h1>Two-step verification</h1>
        {mfa.enrolled && !setup ? (
          <>
            <p className="muted">Enter the code from your authenticator app.</p>
            <ChallengeForm />
          </>
        ) : (
          <>
            {mfa.required ? (
              <p className="alert">Administrators must set up two-step verification to continue.</p>
            ) : null}
            <EnrollForm />
          </>
        )}
        <form action={logout}>
          <button className="btn btn-secondary" type="submit" style={{ width: '100%' }}>
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
