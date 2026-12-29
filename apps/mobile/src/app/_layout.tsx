import { Geologica_400Regular } from '@expo-google-fonts/geologica/400Regular';
import { Geologica_500Medium } from '@expo-google-fonts/geologica/500Medium';
import { Geologica_600SemiBold } from '@expo-google-fonts/geologica/600SemiBold';
import { Geologica_700Bold } from '@expo-google-fonts/geologica/700Bold';
import { Unbounded_700Bold } from '@expo-google-fonts/unbounded/700Bold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';

import { restoreSession, useAuth } from '@/auth/auth';
import { useAppLock } from '@/auth/useAppLock';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { WebFrame } from '@/components/WebFrame';
import { useHiddenInAppSwitcher } from '@/privacy';
import { queryClient } from '@/queries';
import { keepSaved, loadSaved, wipeSaved } from '@/saved';
import { startReports } from '@/reports';
import { color } from '@/theme';
import { useNetwork } from '@/useNetwork';

startReports();
SplashScreen.preventAutoHideAsync();

/** The screen each person belongs on. When their status changes, the router moves them there. */
const startScreens = {
  loading: 'index',
  signedOut: 'index',
  needsPin: 'create-pin',
  locked: 'unlock',
  unlocked: '(tabs)',
};

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Geologica_400Regular,
    Geologica_500Medium,
    Geologica_600SemiBold,
    Geologica_700Bold,
    Unbounded_700Bold,
  });
  // If a font fails, carry on with the phone's own font. Never leave people on the splash.
  const fontsReady = loaded || error !== null;

  const { status } = useAuth();
  const start = startScreens[status];
  useEffect(() => {
    void loadSaved().then(restoreSession);
    return keepSaved();
  }, []);
  useNetwork();
  useHiddenInAppSwitcher();
  useAppLock();

  const ready = fontsReady && status !== 'loading';

  const [played, setPlayed] = useState(false);
  const finish = useCallback(() => setPlayed(true), []);
  // Only new people watch the whole animation. Everyone else goes straight in.
  if (ready && status !== 'signedOut' && !played) setPlayed(true);

  // The next person to sign in on this phone must not see this shop.
  useEffect(() => {
    if (status !== 'signedOut') return;
    queryClient.clear();
    void wipeSaved();
  }, [status]);

  return (
    <QueryClientProvider client={queryClient}>
      <WebFrame>
        <StatusBar style="light" />
        {ready && (
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}
          >
            <Stack.Protected guard={status === 'signedOut'} redirectTo={start}>
              <Stack.Screen name="index" />
              <Stack.Screen name="phone" />
            </Stack.Protected>
            <Stack.Protected guard={status === 'needsPin'} redirectTo={start}>
              <Stack.Screen name="create-pin" />
            </Stack.Protected>
            <Stack.Protected guard={status === 'locked'} redirectTo={start}>
              <Stack.Screen name="unlock" />
            </Stack.Protected>
            <Stack.Protected guard={status === 'unlocked'} redirectTo={start}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="new-sale" />
              <Stack.Screen name="sale/[id]" />
              <Stack.Screen name="match/[id]" />
              <Stack.Screen name="payment/[id]" />
              <Stack.Screen name="withdraw/index" />
              <Stack.Screen name="withdraw/approve" />
              <Stack.Screen name="withdraw/[id]" />
              <Stack.Screen name="bank-account" />
              <Stack.Screen name="report" />
              <Stack.Screen name="staff" />
              <Stack.Screen name="invite-staff" />
              <Stack.Screen name="activity" />
              <Stack.Screen name="security" />
              <Stack.Screen name="change-pin" />
              <Stack.Screen name="evening-payout" />
              <Stack.Screen name="shop-info" />
              <Stack.Screen name="shop-details" />
              <Stack.Screen name="account-number" />
            </Stack.Protected>
            <Stack.Protected guard={__DEV__}>
              <Stack.Screen name="kit" />
            </Stack.Protected>
          </Stack>
        )}
        {/* On top of the app. If the fonts are slow, it stays on the finished logo. */}
        {!(ready && played) && <AnimatedSplash onDone={finish} />}
      </WebFrame>
    </QueryClientProvider>
  );
}
