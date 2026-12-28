import { useEffect } from 'react';
import { AppState } from 'react-native';

import { lock } from './auth';

const LOCK_AFTER = 2 * 60 * 1000;

/** Locks the app when it comes back after 2 minutes or more in the background. */
export function useAppLock() {
  useEffect(() => {
    let leftAt: number | null = null;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt = Date.now();
      if (state === 'active') {
        if (leftAt !== null && Date.now() - leftAt >= LOCK_AFTER) lock();
        leftAt = null;
      }
    });
    return () => subscription.remove();
  }, []);
}
