import { requireAdmin } from '@/lib/auth';
import { logout } from '../login/actions';
import { Nav } from './Nav';

// Admin pages are per-user and must never be statically prerendered or cached.
export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requireAdmin();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/oyoo-mark.svg" alt="" width={32} height={32} />
          Oyoo Foods
        </div>
        <Nav />
        <div style={{ marginTop: 'auto', display: 'grid', gap: 'var(--space-sm)' }}>
          <span className="muted" style={{ fontSize: '0.875rem', wordBreak: 'break-all' }}>
            {email}
          </span>
          <form action={logout}>
            <button className="btn btn-secondary" type="submit" style={{ width: '100%' }}>
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
