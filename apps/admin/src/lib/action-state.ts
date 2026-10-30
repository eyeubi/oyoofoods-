/** Result of an admin server action, shown next to the form that ran it. */
export interface ActionState {
  error: string | null;
  ok: string | null;
}

export const initialActionState: ActionState = { error: null, ok: null };
export const fail = (error: string): ActionState => ({ error, ok: null });
export const done = (ok: string): ActionState => ({ error: null, ok });

export type ServerAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

/** Reads a trimmed string field; empty becomes null. */
export function text(form: FormData, name: string): string | null {
  const v = String(form.get(name) ?? '').trim();
  return v === '' ? null : v;
}
