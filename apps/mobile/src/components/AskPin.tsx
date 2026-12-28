import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { space } from '@/theme';

import { AppText } from './AppText';
import { BackButton } from './BackButton';
import { Button } from './Button';
import { ErrorText } from './ErrorText';
import { Keypad, PinDots } from './Keypad';
import { Screen } from './Screen';

type Props = {
  title: string;
  message: string;
  button: string;
  onBack: () => void;
  /** Gives back what went wrong, in words, or nothing if it worked. */
  onPin: (pin: string) => Promise<string | undefined>;
};

/** A whole screen that asks for a PIN before something important happens. */
export function AskPin({ title, message, button, onBack, onPin }: Props) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string>();

  async function submit() {
    setError(undefined);
    const problem = await onPin(pin);
    if (problem === undefined) return;
    setPin('');
    setError(problem);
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
          <Button title={button} disabled={pin.length < 4} onPress={submit} />
        </View>
      }
    >
      <BackButton onPress={onBack} />
      <AppText variant="title" style={styles.title}>
        {title}
      </AppText>
      <AppText tone="muted">{message}</AppText>
      <View style={styles.pin}>
        <PinDots filled={pin.length} />
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: 10 },
  pin: { flexGrow: 1, justifyContent: 'center', gap: 18, paddingVertical: space.xl },
  footer: { gap: 10 },
});
