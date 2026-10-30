'use client';

import { useActionState } from 'react';
import type { ActionState } from '../stores/actions';
import { setRiderApproval } from './actions';

const initial: ActionState = { error: null, ok: null };

export function RiderActions({ riderId, status }: { riderId: string; status: string }) {
  const [state, action, pending] = useActionState(setRiderApproval, initial);
  return (
    <form action={action} className="actions">
      <input type="hidden" name="riderId" value={riderId} />
      <input
        name="note"
        placeholder="Note to rider (required to reject/suspend)"
        aria-label="Note to rider"
      />
      <div className="action-row">
        {status !== 'approved' ? (
          <button className="btn" name="status" value="approved" disabled={pending}>
            Approve
          </button>
        ) : null}
        {status === 'pending' ? (
          <button className="btn btn-secondary" name="status" value="rejected" disabled={pending}>
            Reject
          </button>
        ) : null}
        {status === 'approved' ? (
          <button
            className="btn btn-secondary"
            name="status"
            value="suspended"
            disabled={pending}
            onClick={(e) => {
              if (!confirm('Suspend this rider? They are taken offline immediately.'))
                e.preventDefault();
            }}
          >
            Suspend
          </button>
        ) : null}
      </div>
      {state.error ? (
        <p className="alert" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="success">{state.ok}</p> : null}
    </form>
  );
}
