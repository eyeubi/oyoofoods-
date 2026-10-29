'use client';

import { useActionState } from 'react';
import { reviewDocument, setStoreStatus, type ActionState } from './actions';

const initial: ActionState = { error: null, ok: null };

export function StoreActions({ storeId, status }: { storeId: string; status: string }) {
  const [state, action, pending] = useActionState(setStoreStatus, initial);
  return (
    <form action={action} className="actions">
      <input type="hidden" name="storeId" value={storeId} />
      <input
        name="note"
        placeholder="Note to merchant (required to reject/suspend)"
        aria-label="Note to merchant"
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
              if (
                !confirm('Suspend this store? It will disappear from the customer app immediately.')
              )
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

export function DocumentActions({ documentId }: { documentId: string }) {
  const [state, action, pending] = useActionState(reviewDocument, initial);
  return (
    <form action={action} className="action-row">
      <input type="hidden" name="documentId" value={documentId} />
      <input name="note" placeholder="Note (optional)" aria-label="Review note" />
      <button className="btn btn-small" name="status" value="approved" disabled={pending}>
        Accept
      </button>
      <button
        className="btn btn-secondary btn-small"
        name="status"
        value="rejected"
        disabled={pending}
      >
        Reject
      </button>
      {state.error ? <span className="alert">{state.error}</span> : null}
    </form>
  );
}
