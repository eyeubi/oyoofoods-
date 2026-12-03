'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '@/components/Icon';

type NavLink = { href: string; label: string; icon: IconName };

export const NAV_GROUPS: Array<{ title: string; links: NavLink[] }> = [
  {
    title: 'Operations',
    links: [
      { href: '/dashboard', label: 'Overview', icon: 'overview' },
      { href: '/dashboard/orders', label: 'Orders', icon: 'orders' },
      { href: '/dashboard/stores', label: 'Stores', icon: 'stores' },
      { href: '/dashboard/riders', label: 'Riders', icon: 'riders' },
      { href: '/dashboard/support', label: 'Support', icon: 'support' },
    ],
  },
  {
    title: 'Business',
    links: [
      { href: '/dashboard/finance', label: 'Finance', icon: 'finance' },
      { href: '/dashboard/reports', label: 'Reports', icon: 'reports' },
      { href: '/dashboard/promos', label: 'Promotions', icon: 'promos' },
      { href: '/dashboard/deals', label: 'Deals', icon: 'deals' },
      { href: '/dashboard/banners', label: 'Home banners', icon: 'banners' },
      { href: '/dashboard/announcements', label: 'Announcements', icon: 'announcements' },
      { href: '/dashboard/areas', label: 'Delivery areas', icon: 'areas' },
    ],
  },
  {
    title: 'Customers',
    links: [{ href: '/dashboard/users', label: 'Users', icon: 'users' }],
  },
  {
    title: 'System',
    links: [
      { href: '/dashboard/settings', label: 'Settings', icon: 'settings' },
      { href: '/dashboard/errors', label: 'Errors', icon: 'errors' },
      { href: '/dashboard/security', label: 'Security', icon: 'security' },
      { href: '/dashboard/audit', label: 'Audit log', icon: 'audit' },
    ],
  },
];

const isActive = (href: string, pathname: string) =>
  href === '/dashboard' ? pathname === href : pathname.startsWith(href);

/** The section a page belongs to, for the top bar. */
export function sectionFor(pathname: string): NavLink | null {
  for (const g of NAV_GROUPS) for (const l of g.links) if (isActive(l.href, pathname)) return l;
  return null;
}

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {NAV_GROUPS.map((g) => (
        <div key={g.title} className="nav-group">
          <div className="nav-title">{g.title}</div>
          {g.links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l.href, pathname) ? 'page' : undefined}
            >
              <Icon name={l.icon} size={18} />
              {l.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Top bar: where you are, today's date and the signed-in administrator. */
export function TopBar({ email }: { email: string | undefined }) {
  const pathname = usePathname();
  const section = sectionFor(pathname);
  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return (
    <div className="topbar">
      <div className="topbar-title">
        {section ? (
          <span className="topbar-icon">
            <Icon name={section.icon} size={18} />
          </span>
        ) : null}
        <div>
          <div className="topbar-section">{section?.label ?? 'Dashboard'}</div>
          <div className="muted topbar-date" suppressHydrationWarning>
            {today}
          </div>
        </div>
      </div>
      <div className="topbar-user" title={email}>
        <span className="avatar" aria-hidden="true">
          {(email ?? 'A').charAt(0).toUpperCase()}
        </span>
        <span className="topbar-email">{email}</span>
      </div>
    </div>
  );
}
