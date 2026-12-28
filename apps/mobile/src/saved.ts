import {
  balanceSchema,
  currentShopSchema,
  paymentPageSchema,
  type PaymentPage,
  type Shop,
} from '@chakam/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aesDecryptAsync, aesEncryptAsync, AESEncryptionKey, AESSealedData } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { balanceKey, paymentsKey, queryClient, shopKey } from '@/queries';

/**
 * The last payments this phone saw, so the list still opens with no internet. AsyncStorage is a
 * plain file and these are customers' names, so they are encrypted. The key is in secure storage.
 */
const DATA = 'chakam.saved';
const KEY = 'chakam.savedKey';
const SAVE_AFTER = 500;
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Each part keeps the time it was true. */
type Saved<T = unknown> = { data: T; at: number };
type SavedFile = { shop: Saved<Shop>; balance?: Saved; payments?: Saved };
type Pages = { pages: PaymentPage[]; pageParams: (string | null)[] };

const allPayments = paymentsKey('all');

/** Puts the saved copy back, with the time it was true. Anything unreadable is thrown away. */
export async function loadSaved() {
  try {
    const [sealed, key] = await Promise.all([
      AsyncStorage.getItem(DATA),
      SecureStore.getItemAsync(KEY, options),
    ]);
    if (!sealed || !key) return;
    const bytes = await aesDecryptAsync(
      AESSealedData.fromCombined(sealed),
      await AESEncryptionKey.import(key, 'base64'),
    );
    const text = new TextDecoder().decode(bytes as Uint8Array);
    // Checked again, because an older version of the app may have written it.
    const { shop, balance, payments } = JSON.parse(text) as SavedFile;
    queryClient.setQueryData(shopKey, currentShopSchema.parse({ shop: shop.data }).shop, {
      updatedAt: shop.at,
    });
    if (balance) {
      const data = balanceSchema.parse(balance.data);
      queryClient.setQueryData(balanceKey, data, { updatedAt: balance.at });
    }
    if (payments) {
      const pages: Pages = { pages: [paymentPageSchema.parse(payments.data)], pageParams: [null] };
      queryClient.setQueryData(allPayments, pages, { updatedAt: payments.at });
    }
  } catch {
    queryClient.clear();
    await wipeSaved();
  }
}

// One at a time and in order, so a save that started before sign-out cannot finish after the wipe.
let work = Promise.resolve();
function inOrder(job: () => Promise<unknown>) {
  // Losing the copy only means there is nothing to show offline.
  work = work.then(job).then(
    () => {},
    () => {},
  );
  return work;
}

/** Without its key the file is noise, so both go. */
export const wipeSaved = () =>
  inOrder(() =>
    Promise.allSettled([AsyncStorage.removeItem(DATA), SecureStore.deleteItemAsync(KEY, options)]),
  );

function current<T>(key: readonly unknown[]): Saved<T> | undefined {
  const state = queryClient.getQueryState<T>(key);
  return state?.data === undefined ? undefined : { data: state.data, at: state.dataUpdatedAt };
}

async function save() {
  const shop = current<Shop | null>(shopKey);
  // Signed out, or no longer in a shop.
  if (!shop?.data) return;
  const list = current<Pages>(allPayments);
  const newest = list?.data.pages[0];
  const saved: SavedFile = {
    shop: { data: shop.data, at: shop.at },
    balance: current(balanceKey),
    payments: list && newest && { data: newest, at: list.at },
  };

  const known = await SecureStore.getItemAsync(KEY, options);
  const key = known
    ? await AESEncryptionKey.import(known, 'base64')
    : await AESEncryptionKey.generate();
  if (!known) await SecureStore.setItemAsync(KEY, await key.encoded('base64'), options);
  const sealed = await aesEncryptAsync(new TextEncoder().encode(JSON.stringify(saved)), key);
  await AsyncStorage.setItem(DATA, await sealed.combined('base64'));
}

/** Saves again a moment after any of it changes. */
export function keepSaved() {
  const watched = new Set([shopKey, balanceKey, allPayments].map((key) => JSON.stringify(key)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (!watched.has(event.query.queryHash)) return;
    timer ??= setTimeout(() => {
      timer = undefined;
      void inOrder(save);
    }, SAVE_AFTER);
  });
}
