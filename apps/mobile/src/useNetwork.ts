import * as Network from 'expo-network';
import { useEffect } from 'react';

import { checkConnection } from '@/api';
import { isOffline, noAnswer } from '@/connection';

/** Airplane mode shows at once, instead of when the next request fails. */
export function useNetwork() {
  useEffect(() => {
    const changed = ({ type }: Network.NetworkState) => {
      if (type === Network.NetworkStateType.NONE) noAnswer(Date.now());
      // A network is not the same as internet, so ask the server before saying we are back.
      else if (isOffline()) void checkConnection();
    };
    // If the phone cannot say, requests still find out.
    Network.getNetworkStateAsync().then(changed, () => {});
    const subscription = Network.addNetworkStateListener(changed);
    return () => subscription.remove();
  }, []);
}
