import { useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useId } from 'react';
import { Platform } from 'react-native';

// Not being able to hide something is never a reason to stop someone using the app.
const ignore = () => {};

/** iPhone. Covers the whole app in the app switcher, whichever screen is open. */
export function useHiddenInAppSwitcher() {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(ignore);
  }, []);
}

/**
 * Android. While this screen is showing, it is blank among the recent apps and cannot be captured.
 * Android has no way to do only the first, so it is just for the balance and the PIN. People still
 * need pictures of the account number.
 */
export function usePrivateScreen() {
  const key = useId();
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      ScreenCapture.preventScreenCaptureAsync(key).catch(ignore);
      return () => void ScreenCapture.allowScreenCaptureAsync(key).catch(ignore);
    }, [key]),
  );
}
