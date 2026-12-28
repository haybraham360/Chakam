import * as SecureStore from 'expo-secure-store';

/**
 * The sale this phone is waiting on. If the app closes or locks while a customer is paying, opening
 * it again goes straight back to that sale. Only the id is kept, and the API says how it stands.
 */
const KEY = 'chakam.sale';

// Losing this only means finding the sale on the Counter, so a failure is never worth an error.
export const rememberSale = (id: string) => SecureStore.setItemAsync(KEY, id).catch(() => {});
export const forgetSale = () => SecureStore.deleteItemAsync(KEY).catch(() => {});
export const rememberedSale = () => SecureStore.getItemAsync(KEY).catch(() => null);
