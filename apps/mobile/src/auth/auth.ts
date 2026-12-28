import { codeSentSchema, signInSchema, tokensSchema } from '@chakam/shared';
import * as Device from 'expo-device';
import { useSyncExternalStore } from 'react';

import { ApiError, request } from '@/api';

import { forgetSale } from '@/sale/openSale';

import { askForBiometrics } from './biometrics';
import { clearSession, loadSession, saveSession, type SavedSession } from './storage';

type Status = 'loading' | 'signedOut' | 'needsPin' | 'locked' | 'unlocked';
type Auth = { status: Status; session: SavedSession | null };

let auth: Auth = { status: 'loading', session: null };
const listeners = new Set<() => void>();

function set(next: Auth) {
  auth = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const snapshot = () => auth;

export function useAuth() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Runs once when the app opens. Someone halfway through sign-up goes back to the PIN step. */
export async function restoreSession() {
  const session = await loadSession();
  if (!session) set({ status: 'signedOut', session });
  else set({ status: session.hasPin ? 'locked' : 'needsPin', session });
}

async function update(changes: Partial<SavedSession>, status = auth.status) {
  // Signed out while we were waiting. Do not bring the session back.
  if (!auth.session) return;
  const session = { ...auth.session, ...changes };
  set({ status, session });
  await saveSession(session);
}

async function forget() {
  set({ status: 'signedOut', session: null });
  void forgetSale();
  await clearSession();
}

// ---- Signing in and out

/** In development no text is sent, so the server gives us the code to fill in. */
export async function requestCode(phone: string) {
  const reply = await request('/auth/code', { method: 'POST', body: { phone } });
  return codeSentSchema.parse(reply).code;
}

export async function signIn(phone: string, code: string) {
  const device = Device.modelName ?? undefined;
  const reply = await request('/auth/verify', { method: 'POST', body: { phone, code, device } });
  const { user, ...tokens } = signInSchema.parse(reply);
  const session = { ...tokens, ...user, biometrics: false };
  await saveSession(session);
  set({ status: user.hasPin ? 'locked' : 'needsPin', session });
}

export async function signOut() {
  const refreshToken = auth.session?.refreshToken;
  await forget();
  if (!refreshToken) return;
  // With no internet the phone still forgets everything, and the server session runs out by itself.
  await request('/auth/logout', { method: 'POST', body: { refreshToken } }).catch(() => {});
}

// ---- Requests from someone who is signed in

let refreshing: Promise<void> | null = null;

/** Each refresh token works once, so requests that fail together must share one refresh. */
function refresh() {
  refreshing ??= swapTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function swapTokens() {
  try {
    const body = { refreshToken: auth.session?.refreshToken ?? '' };
    const reply = await request('/auth/refresh', { method: 'POST', body });
    await update(tokensSchema.parse(reply));
  } catch (error) {
    // Only when the server says so. A bad connection must never sign anyone out.
    if (error instanceof ApiError && error.status === 401) await forget();
    throw error;
  }
}

export const getAccessToken = () => auth.session?.accessToken;

/** Another request may have renewed it already while the one that failed was on its way. */
export async function renewAccessToken(refused: string | undefined) {
  if (getAccessToken() === refused) await refresh();
}

export async function authedRequest(
  path: string,
  options: { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: object; key?: string },
) {
  const token = getAccessToken();
  try {
    return await request(path, { ...options, token });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
  await renewAccessToken(token);
  return request(path, { ...options, token: getAccessToken() });
}

// ---- PIN and lock

export async function createPin(pin: string) {
  try {
    await authedRequest('/me/pin', { method: 'PUT', body: { pin } });
  } catch (error) {
    // An earlier try was saved but its reply got lost. Ask for that PIN instead.
    if (error instanceof ApiError && error.code === 'pin_exists') {
      return update({ hasPin: true }, 'locked');
    }
    throw error;
  }
  await update({ hasPin: true });
}

export function finishPinSetup(biometrics: boolean) {
  return update({ biometrics }, 'unlocked');
}

export const checkPin = (pin: string) =>
  authedRequest('/me/pin/check', { method: 'POST', body: { pin } });

export const changePin = (currentPin: string, pin: string) =>
  authedRequest('/me/pin', { method: 'PUT', body: { currentPin, pin } });

export const setBiometrics = (biometrics: boolean) => update({ biometrics });

export async function unlockWithPin(pin: string) {
  await checkPin(pin);
  await update({}, 'unlocked');
}

/** Opens what is already on this phone. It proves nothing to the server. */
export async function unlockWithBiometrics() {
  if (await askForBiometrics('Unlock Chakam')) await update({}, 'unlocked');
}

export function lock() {
  if (auth.status === 'unlocked') set({ ...auth, status: 'locked' });
}
