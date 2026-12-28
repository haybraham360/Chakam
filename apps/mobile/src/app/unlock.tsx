import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError, messageFor } from '@/api';
import { signOut, unlockWithBiometrics, unlockWithPin, useAuth } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Keypad, PinDots } from '@/components/Keypad';
import { Logo } from '@/components/Logo';
import { Screen } from '@/components/Screen';
import { space } from '@/theme';

/** What a returning person sees first. */
export default function Unlock() {
  const { session } = useAuth();
  const biometrics = session?.biometrics ?? false;
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string>();

  // Offer the fingerprint straight away, once.
  useEffect(() => {
    if (biometrics) unlockWithBiometrics();
  }, [biometrics]);

  // The fourth digit sends it. Until the reply comes, all four stay filled and extra taps do nothing.
  useEffect(() => {
    if (pin.length < 4) return;
    unlockWithPin(pin).catch((failure) => {
      setPin('');
      // The PIN is checked by the server and never kept here, so only a fingerprint works offline.
      setError(
        failure instanceof ApiError
          ? messageFor(failure)
          : `No internet, so we can’t check your PIN. ${
              biometrics
                ? 'Use your fingerprint or face to see your last payments.'
                : 'Try again when you’re connected.'
            }`,
      );
    });
  }, [pin, biometrics]);

  return (
    <Screen
      footer={
        <>
          <Keypad
            corner={biometrics ? unlockWithBiometrics : undefined}
            onDigits={(digit) => {
              setError(undefined);
              setPin((current) => (current + digit).slice(0, 4));
            }}
            onDelete={() =>
              setPin((current) => (current.length < 4 ? current.slice(0, -1) : current))
            }
          />
          <Button title="Sign out" variant="text" onPress={signOut} />
        </>
      }
    >
      <Logo />
      <View style={styles.middle}>
        <AppText variant="title" style={styles.center}>
          Enter your PIN
        </AppText>
        <PinDots filled={pin.length} />
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <AppText tone="muted" style={styles.center}>
            {session?.phone.replace('+234', '0')}
          </AppText>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flexGrow: 1, justifyContent: 'center', gap: 26, paddingVertical: space.xxl },
  center: { textAlign: 'center' },
});
