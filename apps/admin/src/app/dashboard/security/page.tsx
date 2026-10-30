import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { getMfaStatus } from '@/lib/mfa';
import { processStorageCleanup, setMfaRequired } from './actions';

export const metadata: Metadata = { title: 'Security' };

export default async function SecurityPage() {
  const { supabase } = await requireAdmin();
  const [mfa, { data: factors }, { data: queue }] = await Promise.all([
    getMfaStatus(supabase),
    supabase.auth.mfa.listFactors(),
    supabase
      .from('storage_cleanup_queue')
      .select('id, bucket_id, path, is_folder, reason, status, error, created_at')
      .in('status', ['pending', 'failed'])
      .order('created_at')
      .limit(50),
  ]);
  const cleanup = (queue ?? []) as Array<{
    id: number;
    bucket_id: string;
    path: string;
    is_folder: boolean;
    reason: string;
    status: string;
    error: string | null;
    created_at: string;
  }>;
  const verified = (factors?.totp ?? []).filter((f) => f.status === 'verified');

  return (
    <>
      <h1>Security</h1>
      <section className="card stack">
        <h2>Your two-step verification</h2>
        {verified.length ? (
          <>
            <p>
              <span className="badge badge-good">On</span> You sign in with your password and a code
              from your authenticator app.
            </p>
            <ul className="docs">
              {verified.map((f) => (
                <li key={f.id}>
                  <span>{f.friendly_name ?? 'Authenticator'}</span>
                  <span className="muted">added {dateTime(f.created_at)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p>
              <span className="badge badge-bad">Off</span> Anyone with your password can open the
              dashboard. Protect the account with an authenticator app.
            </p>
            <div className="action-row">
              <Link className="btn" href="/login/mfa?setup=1">
                Set up two-step verification
              </Link>
            </div>
          </>
        )}
      </section>

      <section className="card stack">
        <h2>Require it for every administrator</h2>
        <p className="muted">
          When required, admin data and actions only work in sessions that passed two-step
          verification; this is enforced by the database, not just this website. You can switch it
          on only after setting it up for yourself, so nobody is locked out.
        </p>
        <p>
          Status:{' '}
          <span className={`badge ${mfa.required ? 'badge-good' : 'badge-warn'}`}>
            {mfa.required ? 'required' : 'optional'}
          </span>
        </p>
        {mfa.required ? (
          <ActionForm
            action={setMfaRequired.bind(null, false)}
            className="action-row"
            confirmText="Make two-step verification optional for administrators?"
          >
            <button className="btn btn-secondary" type="submit">
              Make optional
            </button>
          </ActionForm>
        ) : (
          <ActionForm action={setMfaRequired.bind(null, true)} className="action-row">
            <button className="btn" type="submit" disabled={!mfa.verified}>
              Require for all admins
            </button>
            {!mfa.verified ? (
              <span className="muted">Set up and use two-step verification first.</span>
            ) : null}
          </ActionForm>
        )}
      </section>

      <section className="card stack">
        <h2>Privacy cleanup</h2>
        <p className="muted">
          Files left behind when people delete their account or a document is removed. They are
          deleted from storage here; the database cannot remove stored files by itself.
        </p>
        {cleanup.length === 0 ? (
          <p className="muted">Nothing waiting.</p>
        ) : (
          <>
            <ul className="docs">
              {cleanup.map((c) => (
                <li key={c.id}>
                  <span>
                    <code>
                      {c.bucket_id}/{c.path}
                      {c.is_folder ? '/*' : ''}
                    </code>{' '}
                    <span className={`badge ${c.status === 'failed' ? 'badge-bad' : 'badge-warn'}`}>
                      {c.status}
                    </span>
                    {c.error ? <div className="muted">{c.error}</div> : null}
                  </span>
                  <span className="muted">
                    {c.reason} · {dateTime(c.created_at)}
                  </span>
                </li>
              ))}
            </ul>
            <ActionForm
              action={processStorageCleanup}
              className="action-row"
              confirmText="Permanently delete these files from storage?"
            >
              <button className="btn" type="submit">
                Delete files now
              </button>
            </ActionForm>
          </>
        )}
      </section>
    </>
  );
}
