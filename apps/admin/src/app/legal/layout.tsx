import type { ReactNode } from 'react';

/** Public legal pages (no sign-in). The apps link here from Account and sign-up. */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <main className="legal">
      <p className="alert" role="note">
        Draft for review: this text describes how the Oyoo Food apps work today. Have it checked by
        a lawyer and fill in the company details before publishing it in the app stores.
      </p>
      {children}
    </main>
  );
}
