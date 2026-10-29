import AsyncStorage from '@react-native-async-storage/async-storage';

// Non-sensitive app preferences only (cart, onboarding flag, chosen address).
// Auth tokens live in SecureStore via @oyoo/ui.

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    if (value === null || value === undefined) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Persisting preferences is best-effort; the app keeps working in memory.
  }
}
