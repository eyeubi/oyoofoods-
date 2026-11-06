import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createResilientFetch,
  isConnectionError,
  isOnline,
  NETWORK_MESSAGE,
  reportNetwork,
  subscribeNetwork,
  TIMEOUT_MESSAGE,
} from './network';
import { toErrorMessage } from './core';

const ok = () => new Response('[]', { status: 200 });
const noSleep = () => Promise.resolve();
const URL_REST = 'https://x.supabase.co/rest/v1/stores';

afterEach(() => reportNetwork(true));

describe('createResilientFetch', () => {
  it('retries a read after a lost connection and marks the app online again', async () => {
    const base = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(ok());
    const seen: boolean[] = [];
    const stop = subscribeNetwork((o) => seen.push(o));
    const f = createResilientFetch({ fetchImpl: base, sleep: noSleep });
    const res = await f(URL_REST);
    stop();
    expect(res.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([false, true]);
    expect(isOnline()).toBe(true);
  });

  it('sends a write only once', async () => {
    const base = vi.fn().mockRejectedValue(new TypeError('Network request failed'));
    const f = createResilientFetch({ fetchImpl: base, sleep: noSleep });
    await expect(
      f('https://x.supabase.co/rest/v1/rpc/place_order', { method: 'POST' }),
    ).rejects.toThrow('Network request failed');
    expect(base).toHaveBeenCalledTimes(1);
    expect(isOnline()).toBe(false);
  });

  it('gives up on reads after the configured retries', async () => {
    const base = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const f = createResilientFetch({ fetchImpl: base, sleep: noSleep, retryDelaysMs: [1, 1] });
    await expect(f(URL_REST)).rejects.toThrow('Failed to fetch');
    expect(base).toHaveBeenCalledTimes(3);
  });

  it('retries a read that got a gateway error and returns the last response', async () => {
    const base = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(ok());
    const f = createResilientFetch({ fetchImpl: base, sleep: noSleep });
    expect((await f(URL_REST)).status).toBe(200);
    const stuck = vi.fn().mockResolvedValue(new Response('', { status: 504 }));
    const g = createResilientFetch({ fetchImpl: stuck, sleep: noSleep, retryDelaysMs: [1] });
    expect((await g(URL_REST)).status).toBe(504);
    expect(stuck).toHaveBeenCalledTimes(2);
  });

  it('stops a request that takes too long, without marking the app offline', async () => {
    // Never answers, but honours the abort signal like a real fetch.
    const hang = vi.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    );
    const f = createResilientFetch({ fetchImpl: hang, timeoutMs: 10, retryDelaysMs: [] });
    await expect(f(URL_REST)).rejects.toThrow(TIMEOUT_MESSAGE);
    expect(isOnline()).toBe(true);
  });

  it('does not retry a request the caller cancelled', async () => {
    const controller = new AbortController();
    const base = vi.fn(async () => {
      controller.abort();
      throw new Error('aborted');
    });
    const f = createResilientFetch({ fetchImpl: base, sleep: noSleep });
    await expect(f(URL_REST, { signal: controller.signal })).rejects.toThrow('aborted');
    expect(base).toHaveBeenCalledTimes(1);
    expect(isOnline()).toBe(true);
  });
});

describe('connection error messages', () => {
  it('maps fetch and time-out failures to the two connection messages', () => {
    expect(toErrorMessage(new Error('TypeError: Network request failed'))).toBe(NETWORK_MESSAGE);
    expect(toErrorMessage(new Error('TypeError: Load failed'))).toBe(NETWORK_MESSAGE);
    expect(toErrorMessage(new Error(`TimeoutError: ${TIMEOUT_MESSAGE}`))).toBe(TIMEOUT_MESSAGE);
    expect(isConnectionError(NETWORK_MESSAGE)).toBe(true);
    expect(isConnectionError('Store is closed')).toBe(false);
  });
});
