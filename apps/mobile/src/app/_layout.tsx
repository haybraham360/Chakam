import { Geologica_400Regular } from '@expo-google-fonts/geologica/400Regular';
import { Geologica_500Medium } from '@expo-google-fonts/geologica/500Medium';
import { Geologica_600SemiBold } from '@expo-google-fonts/geologica/600SemiBold';
import { Geologica_700Bold } from '@expo-google-fonts/geologica/700Bold';
import { Unbounded_700Bold } from '@expo-google-fonts/unbounded/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';

import { AnimatedSplash } from '@/components/AnimatedSplash';
import { color } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Geologica_400Regular,
    Geologica_500Medium,
    Geologica_600SemiBold,
    Geologica_700Bold,
    Unbounded_700Bold,
  });
  // If a font fails, carry on with the phone's own font. Never leave people on the splash.
  const ready = loaded || error !== null;

  const [played, setPlayed] = useState(false);
  const finish = useCallback(() => setPlayed(true), []);

  return (
    <>
      <StatusBar style="light" />
      {ready && (
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}
        >
          <Stack.Protected guard={__DEV__}>
            <Stack.Screen name="kit" />
          </Stack.Protected>
        </Stack>
      )}
      {/* On top of the app. If the fonts are slow, it stays on the finished logo. */}
      {!(ready && played) && <AnimatedSplash onDone={finish} />}
    </>
  );
}
