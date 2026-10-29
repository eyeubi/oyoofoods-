import * as SecureStore from 'expo-secure-store';
import type { SupportedStorage } from '@oyoo/api-client';

// SecureStore values should stay under ~2 KB, but Supabase sessions are larger.
// Values are split into chunks so tokens stay in the Keychain/Keystore rather than
// plaintext AsyncStorage.
const CHUNK_SIZE = 1800;

function safeKey(key: string): string {
  // SecureStore keys may only contain alphanumerics, '.', '-' and '_'.
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

export const secureSessionStorage: SupportedStorage = {
  async getItem(key) {
    const k = safeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${k}.count`);
    if (countRaw === null) return null;
    const count = Number(countRaw);
    const parts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const part = await SecureStore.getItemAsync(`${k}.${i}`);
      if (part === null) return null; // Partially written value: treat as absent.
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(key, value) {
    const k = safeKey(key);
    const previous = Number((await SecureStore.getItemAsync(`${k}.count`)) ?? 0);
    const count = Math.ceil(value.length / CHUNK_SIZE);
    for (let i = 0; i < count; i += 1) {
      await SecureStore.setItemAsync(
        `${k}.${i}`,
        value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      );
    }
    await SecureStore.setItemAsync(`${k}.count`, String(count));
    for (let i = count; i < previous; i += 1) await SecureStore.deleteItemAsync(`${k}.${i}`);
  },
  async removeItem(key) {
    const k = safeKey(key);
    const count = Number((await SecureStore.getItemAsync(`${k}.count`)) ?? 0);
    for (let i = 0; i < count; i += 1) await SecureStore.deleteItemAsync(`${k}.${i}`);
    await SecureStore.deleteItemAsync(`${k}.count`);
  },
};
