import type { Metadata } from 'next';
import { Icon, type IconName } from '@/components/Icon';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

const FEATURES: Array<{ icon: IconName; title: string; body: string }> = [
  {
    icon: 'live',
    title: 'Live orders',
    body: 'See every order, who has it and what needs you now.',
  },
  {
    icon: 'stores',
    title: 'Restaurants and riders',
    body: 'Approve partners, check documents and manage areas.',
  },
  {
    icon: 'finance',
    title: 'Money in one place',
    body: 'Payouts, refunds, deals and reports for each day.',
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="login">
      <section className="login-hero" aria-hidden="true">
        <img className="login-plate login-plate-a" src="/brand/plate-2.jpg" alt="" />
        <img className="login-plate login-plate-b" src="/brand/plate-4.jpg" alt="" />
        <img className="login-plate login-plate-c" src="/brand/plate-5.jpg" alt="" />
        <div className="login-hero-text">
          <div className="login-mark">
            <img src="/oyoo-mark.svg" alt="" width={56} height={56} />
          </div>
          <p className="login-kicker">Oyoo Food Admin</p>
          <h2 className="login-headline">Run the whole kitchen-to-door service from one place.</h2>
          <ul className="login-features">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <span className="login-feature-icon">
                  <Icon name={f.icon} size={18} />
                </span>
                <span>
                  <strong>{f.title}</strong>
                  <span className="login-feature-body">{f.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="brand">
            <img src="/oyoo-mark.svg" alt="" width={40} height={40} />
            Oyoo Food
          </div>
          <div>
            <h1>Welcome back</h1>
            <p className="muted">Sign in to the operations dashboard.</p>
          </div>
          <LoginForm
            initialError={
              error === 'not_admin' ? 'This account does not have administrator access.' : null
            }
          />
          <p className="login-note">
            <Icon name="security" size={16} />
            Administrator accounts can be protected with two-step verification.
          </p>
        </div>
      </section>
    </main>
  );
}
