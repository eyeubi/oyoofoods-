'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [{ href: '/dashboard', label: 'Overview' }];

// Modules are listed only once they exist; see docs/IMPLEMENTATION_PLAN.md for the roadmap.
export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={pathname === l.href ? 'page' : undefined}>
          {l.label}
        </Link>
      ))}
      <p className="soon">Approvals, orders, finance and settings arrive in Phase 5.</p>
    </nav>
  );
}
