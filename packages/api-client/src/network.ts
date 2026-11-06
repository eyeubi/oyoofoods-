// Weak-network handling shared by every Supabase client: request time limits, retries for reads and
// an app-wide online/offline flag that screens can show.

export const TIMEOUT_MESSAGE = 'The connection is too slow. Please try again.';
export const NETWORK_MESSAGE = 'Network error. Check your connection and try again.';

/** True for the two messages a failed connection produces, so screens can explain what to do next. */
export function isConnectionError(message: string | null | undefined): boolean {
  return message === TIMEOUT_MESSAGE || message === NETWORK_MESSAGE;
}

export class NetworkTimeoutError extends Error {
  constructor() {
    super(TIMEOUT_MESSAGE);
    this.name = 'TimeoutError';
  }
}

// ---------------------------------------------------------------------------------------------
// Online flag. A request that cannot reach the server marks the app offline; any response (even
// an error status) marks it online again.

type Listener = (online: boolean) => void;
let online = true;
const listeners = new Set<Listener>();

export function isOnline(): boolean {
  return online;
}

export function subscribeNetwork(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportNetwork(next: boolean): void {
  if (next === online) return;
  online = next;
  for (const listener of [...listeners]) listener(next);
}

let probeTarget: { url: string; apikey: string } | null = null;

/** Called by createOyooClient so the app can check the connection without making a real request. */
export function setProbeTarget(supabaseUrl: string, anonKey: string): void {
  probeTarget = { url: `${supabaseUrl.replace(/\/$/, '')}/auth/v1/health`, apikey: anonKey };
}

/** Asks the server whether it can be reached and updates the online flag. */
export async function probeNetwork(timeoutMs = 8000): Promise<boolean> {
  if (!probeTarget) return online;
  try {
    await attempt(
      (input, init) => fetch(input, init),
      probeTarget.url,
      { method: 'GET', headers: { apikey: probeTarget.apikey } },
      timeoutMs,
    );
    reportNetwork(true);
    return true;
  } catch {
    reportNetwork(false);
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// fetch with a time limit and retries.

export interface ResilientFetchOptions {
  /** Time allowed until the response starts, for ordinary requests. */
  timeoutMs?: number;
  /** Time allowed for file uploads to Storage. */
  uploadTimeoutMs?: number;
  /** Waits before each retry of a read; their count is the number of retries. */
  retryDelaysMs?: number[];
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

// Gateway errors, PostgREST still loading its schema (503) and Cloudflare connection errors (520).
const RETRY_STATUSES = new Set([502, 503, 504, 520]);

/**
 * Reads (GET/HEAD) are retried after a lost connection, a time-out or a gateway error, waiting a
 * little longer each time. Writes are sent once: retrying them could repeat an action, so the
 * screen reports the error and lets the person decide (checkout is safe to repeat; it is idempotent).
 */
export function createResilientFetch(options: ResilientFetchOptions = {}): typeof fetch {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const uploadTimeoutMs = options.uploadTimeoutMs ?? 90_000;
  const delays = options.retryDelaysMs ?? [700, 2000];
  // Looked up on every call so tests and polyfills that replace the global fetch are respected.
  const base: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  return async (input, init) => {
    const method = (
      init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')
    ).toUpperCase();
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    const isRead = method === 'GET' || method === 'HEAD';
    const timeout = !isRead && url.includes('/storage/v1/') ? uploadTimeoutMs : timeoutMs;
    const retries = isRead ? delays.length : 0;

    for (let i = 0; ; i++) {
      try {
        const response = await attempt(base, input as FetchInput, init, timeout);
        reportNetwork(true);
        if (i < retries && RETRY_STATUSES.has(response.status)) {
          await sleep(delays[i]!);
          continue;
        }
        return response;
      } catch (error) {
        // The caller cancelled the request: not a network problem, and not ours to retry.
        if (init?.signal?.aborted) throw error;
        // A time-out means the network is slow, not absent; anything else means it is unreachable.
        if (!(error instanceof NetworkTimeoutError)) reportNetwork(false);
        if (i >= retries) throw error;
        await sleep(delays[i]!);
      }
    }
  };
}

// The DOM and React Native typings describe fetch's first argument differently.
type FetchInput = Parameters<typeof fetch>[0];

async function attempt(
  base: typeof fetch,
  input: FetchInput,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const outer = init?.signal;
  const forward = () => controller.abort();
  if (outer?.aborted) controller.abort();
  outer?.addEventListener('abort', forward);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await base(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new NetworkTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', forward);
  }
}
