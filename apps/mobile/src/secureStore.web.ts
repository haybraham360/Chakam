import type { SecureStoreOptions } from 'expo-secure-store';

/**
 * Browsers have nothing like the Keychain, so the web version is only for the demo. Each tab keeps
 * its own copy and forgets it when it closes, so one tab can be the owner and another the staff.
 */
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;

export const getItemAsync = async (key: string, _options?: SecureStoreOptions) =>
  sessionStorage.getItem(key);
export const setItemAsync = async (key: string, value: string, _options?: SecureStoreOptions) =>
  sessionStorage.setItem(key, value);
export const deleteItemAsync = async (key: string, _options?: SecureStoreOptions) =>
  sessionStorage.removeItem(key);
