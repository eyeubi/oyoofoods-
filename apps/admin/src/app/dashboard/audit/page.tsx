import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { dateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Audit log' };

const PAGE_SIZE = 50;

interface Entry {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  actor: { full_name: string | null; email: string | null } | null;
}

/** Links an audit entry to the admin page for its entity, when there is one. */
function entityHref(e: Entry): string | null {
  if (!e.entity_id) return null;
  if (e.entity_type === 'order') return `/dashboard/orders/${e.entity_id}`;
  if (e.entity_type === 'support_tickets') return `/dashboard/support/${e.entity_id}`;
  return null;
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { supabase } = await requireAdmin();
  const params = await searchParams;
  const q = (params.q ?? '').replace(/[^a-z0-9_.]/gi, '').toLowerCase();
  const page = Math.max(1, Number(params.page) || 1);

  let query = supabase
    .from('audit_logs')
    .select(
      'id, action, entity_type, entity_id, details, created_at, actor:profiles!audit_logs_actor_id_fkey(full_name, email)',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.ilike('action', `%${q}%`);
  const { data, error, count } = await query;
  const entries = (data ?? []) as unknown as Entry[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const href = (p: number) => `/dashboard/audit?q=${encodeURIComponent(q)}&page=${p}`;

  return (
    <>
      <h1>Audit log</h1>
      <p className="muted">
        Every administrative action and configuration change, newest first. Entries cannot be edited
        or deleted.
      </p>
      <form className="search" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Action, e.g. payout or store.status"
          aria-label="Filter by action"
        />
        <button className="btn btn-secondary" type="submit">
          Filter
        </button>
      </form>
      {error ? <p className="alert">Could not load the audit log: {error.message}</p> : null}
      {!error && entries.length === 0 ? <p className="muted">No entries.</p> : null}
      {entries.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const link = entityHref(e);
                return (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dateTime(e.created_at)}</td>
                    <td>
                      {e.actor?.full_name ?? e.actor?.email ?? (
                        <span className="muted">system</span>
                      )}
                    </td>
                    <td>
                      <code>{e.action}</code>
                    </td>
                    <td>
                      {e.entity_type}
                      <div className="muted" style={{ fontSize: '0.8rem', wordBreak: 'break-all' }}>
                        {link ? <Link href={link}>{e.entity_id}</Link> : e.entity_id}
                      </div>
                    </td>
                    <td>
                      <details>
                        <summary className="muted">view</summary>
                        <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem', maxWidth: 480 }}>
                          {JSON.stringify(e.details, null, 2)}
                        </pre>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={href(page - 1)}>← Newer</Link> : <span />}
          <span className="muted">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={href(page + 1)}>Older →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
