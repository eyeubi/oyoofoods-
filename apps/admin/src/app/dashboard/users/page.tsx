import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requireAdmin } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { setAccountStatus } from './actions';

export const metadata: Metadata = { title: 'Users' };

const ROLES = ['all', 'customer', 'merchant', 'rider', 'admin'] as const;
type RoleFilter = (typeof ROLES)[number];
const PAGE_SIZE = 25;

interface UserRow {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  status_reason: string | null;
  created_at: string;
  user_roles: Array<{ role: string }>;
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; q?: string; page?: string; status?: string }>;
}) {
  const { supabase, userId } = await requireAdmin();
  const params = await searchParams;
  const role: RoleFilter = ROLES.find((r) => r === params.role) ?? 'all';
  const suspendedOnly = params.status === 'suspended';
  // PostgREST filter syntax uses commas and parentheses; keep only safe characters.
  const q = (params.q ?? '').replace(/[^\p{L}\p{N}@.+_ -]/gu, '').trim();
  const page = Math.max(1, Number(params.page) || 1);

  let query = supabase
    .from('profiles')
    .select(
      `id, full_name, email, phone, status, status_reason, created_at,
       user_roles!user_roles_user_id_fkey${role === 'all' ? '' : '!inner'}(role)`,
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (role !== 'all') query = query.eq('user_roles.role', role);
  if (suspendedOnly) query = query.eq('status', 'suspended');
  if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
  const { data, error, count } = await query;
  const users = (data ?? []) as unknown as UserRow[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const href = (p: number) =>
    `/dashboard/users?role=${role}&q=${encodeURIComponent(q)}&page=${p}${suspendedOnly ? '&status=suspended' : ''}`;

  return (
    <>
      <h1>Users</h1>
      <nav className="tabs" aria-label="Role">
        {ROLES.map((r) => (
          <Link
            key={r}
            href={`/dashboard/users?role=${r}`}
            aria-current={r === role && !suspendedOnly ? 'page' : undefined}
          >
            {r === 'all' ? 'Everyone' : `${r[0]!.toUpperCase()}${r.slice(1)}s`}
          </Link>
        ))}
        <Link
          href="/dashboard/users?status=suspended"
          aria-current={suspendedOnly ? 'page' : undefined}
        >
          Suspended
        </Link>
      </nav>
      <form className="search" role="search">
        <input type="hidden" name="role" value={role} />
        <input
          name="q"
          defaultValue={q}
          placeholder="Name, email or phone"
          aria-label="Search users"
        />
        <button className="btn btn-secondary" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="alert">Could not load users: {error.message}</p> : null}
      {!error && users.length === 0 ? <p className="muted">No users found.</p> : null}
      {users.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Contact</th>
                <th>Roles</th>
                <th>Joined</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name ?? '—'}</td>
                  <td>
                    {u.email ?? '—'}
                    <div className="muted">{u.phone ?? ''}</div>
                  </td>
                  <td>{u.user_roles.map((r) => r.role).join(', ') || '—'}</td>
                  <td>{dateOnly(u.created_at)}</td>
                  <td>
                    <span className={`badge ${u.status === 'active' ? 'badge-good' : 'badge-bad'}`}>
                      {u.status}
                    </span>
                    {u.status_reason ? <div className="muted">{u.status_reason}</div> : null}
                  </td>
                  <td>
                    {u.id === userId ? (
                      <span className="muted">You</span>
                    ) : u.status === 'active' ? (
                      <ActionForm
                        action={setAccountStatus.bind(null, u.id)}
                        className="action-row"
                        confirmText={`Suspend ${u.full_name ?? 'this user'}? They are signed out of every app.`}
                      >
                        <input type="hidden" name="status" value="suspended" />
                        <input
                          name="reason"
                          placeholder="Reason"
                          aria-label="Suspension reason"
                          required
                        />
                        <button className="btn btn-secondary btn-small" type="submit">
                          Suspend
                        </button>
                      </ActionForm>
                    ) : (
                      <ActionForm action={setAccountStatus.bind(null, u.id)} className="action-row">
                        <input type="hidden" name="status" value="active" />
                        <button className="btn btn-small" type="submit">
                          Reactivate
                        </button>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {pages > 1 ? (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? <Link href={href(page - 1)}>← Previous</Link> : <span />}
          <span className="muted">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={href(page + 1)}>Next →</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
