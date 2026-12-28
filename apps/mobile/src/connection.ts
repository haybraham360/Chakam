import { useSyncExternalStore } from 'react';

/**
 * Whether the server can be reached. The newest evidence wins: any answer from the server means yes,
 * and a request that got no answer, or a phone with no network, means no.
 */
let offline = false;
let lastAnswer = 0;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === offline) return;
  offline = next;
  listeners.forEach((listener) => listener());
}

export function answered() {
  lastAnswer = Date.now();
  set(false);
}

/** A request sent before the latest answer is old news, however late it gives up. */
export function noAnswer(sentAt: number) {
  if (sentAt >= lastAnswer) set(true);
}

export const isOffline = () => offline;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useOffline = () => useSyncExternalStore(subscribe, isOffline, isOffline);
