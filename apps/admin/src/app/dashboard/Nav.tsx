'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/dashboard', label: 'Overview' },
  { href: '/dashboard/stores', label: 'Stores' },
  { href: '/dashboard/riders', label: 'Riders' },
];

// Modules are listed only once they exist; see docs/IMPLEMENTATION_PLAN.md for the roadmap.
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
      <p className="soon">Orders, finance and settings arrive in Phase 5.</p>
    </nav>
  );
}
