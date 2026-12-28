import { formatNaira, LARGEST_SALE, SMALLEST_SALE } from '@chakam/shared';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { messageFor } from '@/api';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Keypad } from '@/components/Keypad';
import { Screen } from '@/components/Screen';
import { startSale } from '@/queries';
import { color, font, space } from '@/theme';

/** Screen 11 */
export default function NewSale() {
  const [kobo, setKobo] = useState(0);
  const [note, setNote] = useState('');
  const [typingNote, setTypingNote] = useState(false);
  const [error, setError] = useState<string>();
  const lastTry = useRef({ sale: '', key: '' });

  // Typing 5 after ₦500 gives ₦5,005.
  function type(digits: string) {
    const next = Number(`${kobo / 100}${digits}`) * 100;
    setError(next > LARGEST_SALE ? `The largest sale is ${formatNaira(LARGEST_SALE)}.` : undefined);
    if (next <= LARGEST_SALE) setKobo(next);
  }

  async function start() {
    if (kobo < SMALLEST_SALE) {
      setError(`The smallest sale is ${formatNaira(SMALLEST_SALE)}.`);
      return;
    }
    setError(undefined);
    // If the reply got lost, trying again sends the same key, and the server gives back the sale it
    // already made. A different amount or note is a different sale, so it gets a new key.
    const body = { amountKobo: kobo, note };
    const sale = JSON.stringify(body);
    if (lastTry.current.sale !== sale) lastTry.current = { sale, key: randomUUID() };
    try {
      const { id } = await startSale(body, lastTry.current.key);
      router.replace({ pathname: '/sale/[id]', params: { id } });
    } catch (problem) {
      setError(messageFor(problem));
    }
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {/* The phone's own keyboard needs this space while the note is being typed. */}
          {!typingNote && (
            <Keypad
              corner="00"
              onDigits={type}
              onDelete={() => {
                setError(undefined);
                setKobo(Math.floor(kobo / 1000) * 100);
              }}
            />
          )}
          <Button title="Wait for payment" onPress={start} />
        </View>
      }
    >
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} />
        <AppText variant="heading">New sale</AppText>
        <View style={styles.balance} />
      </View>
      <View style={styles.middle}>
        <Amount kobo={kobo} variant="hero" tone={kobo === 0 ? 'muted' : 'text'} />
        {error && <ErrorText>{error}</ErrorText>}
        <View style={styles.note}>
          <AppText variant="small" tone="muted">
            What for? (optional)
          </AppText>
          <TextInput
            accessibilityLabel="What for? Optional"
            value={note}
            onChangeText={setNote}
            onFocus={() => setTypingNote(true)}
            onBlur={() => setTypingNote(false)}
            maxLength={60}
            returnKeyType="done"
            selectionColor={color.yellow}
            style={styles.input}
          />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balance: { width: 44 },
  middle: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
    paddingVertical: space.lg,
  },
  note: { alignItems: 'center', gap: space.sm, alignSelf: 'stretch' },
  input: {
    width: '78%',
    minHeight: 46,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderWidth: 1.5,
    borderColor: color.border,
    borderRadius: 23,
    color: color.text,
    fontFamily: font.medium,
    fontSize: 16,
    textAlign: 'center',
  },
  footer: { gap: 14 },
});
