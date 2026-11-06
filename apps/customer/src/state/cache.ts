import AsyncStorage from '@react-native-async-storage/async-storage';
import { readJson, writeJson } from './storage';

// Last good copy of screens, shown straight away and kept on screen when the network fails.
// Keys under USER_PREFIX hold the customer's own orders and addresses and are removed when they sign out.

const PREFIX = 'oyoo.cache.';
const USER_PREFIX = `${PREFIX}u.`;

export interface Cached<T> {
  savedAt: string;
  data: T;
}

export const cacheKeys = {
  home: (lat: number | null, lng: number | null) =>
    `${PREFIX}home:${lat === null || lng === null ? 'none' : `${lat.toFixed(2)},${lng.toFixed(2)}`}`,
  settings: `${PREFIX}settings`,
  addresses: (userId: string) => `${USER_PREFIX}${userId}:addresses`,
  orders: (userId: string) => `${USER_PREFIX}${userId}:orders`,
  order: (userId: string, orderId: string) => `${USER_PREFIX}${userId}:order:${orderId}`,
};

export function readCache<T>(key: string): Promise<Cached<T> | null> {
  return readJson<Cached<T>>(key);
}

export function writeCache<T>(key: string, data: T): Promise<void> {
  return writeJson(key, { savedAt: new Date().toISOString(), data } satisfies Cached<T>);
}

export function dropCache(key: string): Promise<void> {
  return writeJson(key, null);
}

/** Removes the saved orders and addresses; called on sign-out so the next person cannot see them. */
export async function clearUserCache(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(USER_PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // Best-effort, like the rest of local storage.
  }
}
