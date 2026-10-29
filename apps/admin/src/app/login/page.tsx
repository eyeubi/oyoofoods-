import type { Metadata } from 'next';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div className="brand">
          <img src="/oyoo-mark.svg" alt="" width={40} height={40} />
          Oyoo Foods Admin
        </div>
        <h1>Sign in</h1>
        <LoginForm
          initialError={
            error === 'not_admin' ? 'This account does not have administrator access.' : null
          }
        />
      </div>
    </main>
  );
}
