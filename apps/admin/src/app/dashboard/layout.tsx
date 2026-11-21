import { requireAdmin } from '@/lib/auth';
import { Icon } from '@/components/Icon';
import { logout } from '../login/actions';
import { Nav, TopBar } from './Nav';

// Admin pages are per-user and must never be statically prerendered or cached.
export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requireAdmin();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src="/oyoo-mark.svg" alt="" width={36} height={36} />
          <div>
            <div className="sidebar-name">Oyoo Food</div>
            <div className="sidebar-sub">Admin</div>
          </div>
        </div>
        <Nav />
        <form action={logout} className="sidebar-footer">
          <button className="sidebar-logout" type="submit">
            <Icon name="logout" size={18} />
            Sign out
          </button>
        </form>
      </aside>
      <div className="main-wrap">
        <TopBar email={email} />
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
