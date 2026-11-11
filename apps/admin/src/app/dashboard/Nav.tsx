'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/dashboard', label: 'Overview' },
  { href: '/dashboard/orders', label: 'Orders' },
  { href: '/dashboard/stores', label: 'Stores' },
  { href: '/dashboard/riders', label: 'Riders' },
  { href: '/dashboard/users', label: 'Users' },
  { href: '/dashboard/finance', label: 'Finance' },
  { href: '/dashboard/reports', label: 'Reports' },
  { href: '/dashboard/promos', label: 'Promotions' },
  { href: '/dashboard/banners', label: 'Home banners' },
  { href: '/dashboard/announcements', label: 'Announcements' },
  { href: '/dashboard/areas', label: 'Delivery areas' },
  { href: '/dashboard/support', label: 'Support' },
  { href: '/dashboard/settings', label: 'Settings' },
  { href: '/dashboard/errors', label: 'Errors' },
  { href: '/dashboard/security', label: 'Security' },
  { href: '/dashboard/audit', label: 'Audit log' },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={
            (l.href === '/dashboard' ? pathname === l.href : pathname.startsWith(l.href))
              ? 'page'
              : undefined
          }
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
