import type { Tokens } from '@chakam/shared';
import * as SecureStore from 'expo-secure-store';

/** What this phone remembers. The PIN is never here. */
export type SavedSession = Tokens & { phone: string; hasPin: boolean; biometrics: boolean };

const KEY = 'chakam.session';

// Kept in the iPhone Keychain or encrypted by the Android Keystore. AsyncStorage is a plain file.
const options: SecureStore.SecureStoreOptions = {
  // Never copied to another phone through a backup.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function loadSession(): Promise<SavedSession | null> {
  try {
    const saved = await SecureStore.getItemAsync(KEY, options);
    return saved ? (JSON.parse(saved) as SavedSession) : null;
  } catch {
    // The phone can no longer read it, for example after a restore. Signing in again fixes that.
    await clearSession();
    return null;
  }
}

export function saveSession(session: SavedSession) {
  return SecureStore.setItemAsync(KEY, JSON.stringify(session), options);
}

export function clearSession() {
  return SecureStore.deleteItemAsync(KEY, options);
}
