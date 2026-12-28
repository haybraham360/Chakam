import { LIVE_PING_SECONDS, LIVE_SIGNED_OUT, liveMessageSchema } from '@chakam/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { apiUrl } from '@/api';
import { getAccessToken, renewAccessToken } from '@/auth/auth';
import { answered } from '@/connection';
import { refreshMoney, stillUpToDate } from '@/queries';

const liveUrl = `${apiUrl.replace(/^http/, 'ws')}/live`;
const POLL = 15_000;
const LONGEST_WAIT = 5_000;
const REFRESH_GAP = 500;
const SILENCE = 2 * LIVE_PING_SECONDS * 1000;

let connected = false;
const listeners = new Set<() => void>();

function setConnected(next: boolean) {
  connected = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const snapshot = () => connected;

/** Whether payments will show up here the moment they land. */
export const useConnected = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/** Keeps money on the screen up to date while someone is signed in and looking at the app. */
export function useLive() {
  useEffect(() => startLive(), []);
}

/**
 * A live message only means "something changed, go and check". What people see always comes from
 * the API, so a message that is late, lost or repeated can never show the wrong thing.
 */
function startLive() {
  let running = false;
  let socket: WebSocket | null = null;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  // Whenever the connection is down, check every 15 seconds instead.
  const startPolling = () => {
    poll ??= setInterval(refreshMoney, POLL);
  };
  const stopPolling = () => {
    clearInterval(poll);
    poll = undefined;
  };

  function connect() {
    const token = getAccessToken();
    const current = new WebSocket(liveUrl);
    socket = current;

    const lost = async (code?: number) => {
      // We closed it ourselves, or a newer one has taken over.
      if (socket !== current) return;
      socket = null;
      clearTimeout(silence);
      current.close();
      // Find out now whether it is only this connection or the whole internet.
      if (connected) void refreshMoney();
      setConnected(false);
      startPolling();
      // If this fails they are offline or signed out, and normal requests deal with both.
      if (code === LIVE_SIGNED_OUT) await renewAccessToken(token).catch(() => {});
      if (!running || socket) return;
      retry = setTimeout(connect, Math.min(1000 * 2 ** failures, LONGEST_WAIT));
      failures += 1;
    };
    // A phone that loses signal may never be told. The server pings, so silence means it is gone.
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(lost, SILENCE);
    };

    heard();
    current.onopen = () => current.send(JSON.stringify({ type: 'hello', token }));
    current.onclose = ({ code }) => void lost(code);
    current.onmessage = ({ data }) => {
      if (socket !== current) return;
      heard();
      answered();
      const message = liveMessageSchema.safeParse(JSON.parse(String(data)));
      const type = message.data?.type;
      if (type && type !== 'ready' && type !== 'ping') void refreshSoon();
      if (type === 'ping' && !again) stillUpToDate();
      if (type === 'ready') {
        failures = 0;
        setConnected(true);
        stopPolling();
        // Catch up on anything that landed while we were away.
        void refreshMoney();
      }
    };
  }

  function start() {
    if (running) return;
    running = true;
    failures = 0;
    startPolling();
    connect();
  }

  function stop() {
    running = false;
    const old = socket;
    socket = null;
    old?.close();
    setConnected(false);
    clearTimeout(retry);
    clearTimeout(silence);
    stopPolling();
  }

  start();
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'background') stop();
    if (state === 'active') {
      void refreshMoney();
      start();
    }
  });
  return () => {
    appState.remove();
    stop();
  };
}

let refreshing = false;
let again = false;

/**
 * The first payment shows at once. In a rush, the rest share a refresh every half second, so we do
 * not use up someone's data asking for the same list again and again.
 */
async function refreshSoon() {
  again = true;
  if (refreshing) return;
  refreshing = true;
  while (again) {
    again = false;
    await refreshMoney();
    await new Promise((resolve) => setTimeout(resolve, REFRESH_GAP));
  }
  refreshing = false;
}
