import { isWeakPin } from '@chakam/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { createPin, finishPinSetup } from '@/auth/auth';
import { askForBiometrics, canUseBiometrics } from '@/auth/biometrics';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Keypad, PinDots } from '@/components/Keypad';
import { Screen } from '@/components/Screen';
import { space } from '@/theme';

/** Screen 03 */
export default function CreatePin() {
  const [pin, setPin] = useState('');
  /** The PIN from the first time, while they enter it again. */
  const [first, setFirst] = useState<string>();
  const [error, setError] = useState<string>();
  const [offerBiometrics, setOfferBiometrics] = useState(false);

  function startAgain(message?: string) {
    setPin('');
    setFirst(undefined);
    setError(message);
  }

  async function next() {
    if (first === undefined) {
      if (isWeakPin(pin)) return startAgain('That PIN is too easy to guess. Choose another.');
      setFirst(pin);
      setPin('');
      setError(undefined);
      return;
    }
    if (pin !== first) return startAgain('Those PINs were different. Start again.');
    try {
      await createPin(pin);
    } catch (failure) {
      setError(messageFor(failure));
      return;
    }
    if (await canUseBiometrics()) setOfferBiometrics(true);
    else await finishPinSetup(false);
  }

  if (offerBiometrics) {
    return (
      <Screen
        footer={
          <>
            <Button
              title="Use fingerprint or face"
              icon="face"
              onPress={async () => {
                if (await askForBiometrics('Turn on fingerprint or face')) {
                  await finishPinSetup(true);
                }
              }}
            />
            <Button title="Not now" variant="text" onPress={() => finishPinSetup(false)} />
          </>
        }
      >
        <View style={styles.offer}>
          <AppText variant="title">Unlock faster?</AppText>
          <AppText tone="muted">
            Open Chakam with your fingerprint or face. Your PIN still works.
          </AppText>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <Keypad
            onDigits={(digit) => {
              setError(undefined);
              setPin((current) => (current + digit).slice(0, 4));
            }}
            onDelete={() => setPin((current) => current.slice(0, -1))}
          />
          <Button title="Continue" disabled={pin.length < 4} onPress={next} />
        </View>
      }
    >
      <View style={styles.top}>
        {first !== undefined && <BackButton onPress={() => startAgain()} />}
      </View>
      <AppText variant="title" style={styles.title}>
        {first === undefined ? 'Create a PIN' : 'Enter it again'}
      </AppText>
      <AppText tone="muted">
        {first === undefined
          ? 'You’ll use it to open the app and approve withdrawals.'
          : 'This makes sure you typed what you meant.'}
      </AppText>
      <View style={styles.dots}>
        <PinDots filled={pin.length} />
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <AppText tone="muted" style={styles.hint}>
            Don’t use your birthday or 1234.
          </AppText>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { minHeight: 44 },
  title: { marginTop: 18, marginBottom: 10 },
  dots: { flexGrow: 1, justifyContent: 'center', gap: 22, paddingVertical: space.xxl },
  hint: { textAlign: 'center' },
  footer: { gap: 14 },
  offer: { flexGrow: 1, justifyContent: 'center', gap: 10 },
});
