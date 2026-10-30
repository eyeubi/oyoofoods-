'use client';

import { useActionState, type ReactNode } from 'react';
import { initialActionState, type ServerAction } from '@/lib/action-state';

/**
 * A form bound to an admin server action. Shows the action's error or success message and
 * disables its controls while it runs. `confirmText` asks before submitting.
 */
export function ActionForm({
  action,
  children,
  className = 'actions',
  confirmText,
}: {
  action: ServerAction;
  children: ReactNode;
  className?: string;
  confirmText?: string;
}) {
  const [state, run, pending] = useActionState(action, initialActionState);
  return (
    <form
      action={run}
      className={className}
      onSubmit={(e) => {
        if (confirmText && !confirm(confirmText)) e.preventDefault();
      }}
    >
      <fieldset className="plain" disabled={pending}>
        {children}
      </fieldset>
      {state.error ? (
        <p className="alert" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="success" role="status">
          {state.ok}
        </p>
      ) : null}
    </form>
  );
}
