import {
  codeSchema,
  DEMO_CODE,
  DEMO_OWNER,
  DEMO_STAFF,
  isDemoPhone,
  phoneSchema,
} from '@chakam/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { requestCode, signIn } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { isPublicDemo } from '@/demo';
import { space } from '@/theme';

const WAIT_SECONDS = 30;

/** Screen 02 */
export default function Phone() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [filledIn, setFilledIn] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [phoneError, setPhoneError] = useState<string>();
  const [codeError, setCodeError] = useState<string>();

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  function change(next: string) {
    setPhone(next);
    // A code only works for the number it was sent to.
    setCodeSent(false);
  }

  async function sendCode(to: string) {
    const parsed = phoneSchema.safeParse(to);
    if (!parsed.success) {
      setPhoneError('Enter a Nigerian mobile number, like 0803 555 0142.');
      return;
    }
    if (isPublicDemo && !isDemoPhone(parsed.data)) {
      setPhoneError('This is a demo. Choose one of the two logins below, not your own number.');
      return;
    }
    setPhoneError(undefined);
    setCodeError(undefined);
    try {
      const reply = await requestCode(parsed.data);
      const testCode = isPublicDemo && isDemoPhone(parsed.data) ? DEMO_CODE : reply;
      setCode(testCode ?? '');
      setFilledIn(testCode !== undefined);
      setCodeSent(true);
      setWait(WAIT_SECONDS);
    } catch (error) {
      setPhoneError(messageFor(error));
    }
  }

  function signInAs(person: { phone: string }) {
    const local = person.phone.replace('+234', '0');
    change(local);
    return sendCode(local);
  }

  async function checkCode() {
    if (!codeSchema.safeParse(code).success) {
      setCodeError('Enter the 6 digits from the text.');
      return;
    }
    setCodeError(undefined);
    try {
      await signIn(phoneSchema.parse(phone), code);
    } catch (error) {
      setCodeError(messageFor(error));
    }
  }

  return (
    <Screen
      footer={<Button title="Continue" onPress={codeSent ? checkCode : () => sendCode(phone)} />}
    >
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        What’s your number?
      </AppText>
      <AppText tone="muted">
        {isPublicDemo
          ? 'This is a demo with test money. Choose who you want to be.'
          : 'We’ll text you a 6-digit code to sign in.'}
      </AppText>

      <View style={styles.fields}>
        <TextField
          label="Phone number"
          value={phone}
          onChangeText={change}
          error={phoneError}
          placeholder="0803 555 0142"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          autoFocus={!isPublicDemo}
        />
        {codeSent && (
          <TextField
            label="Code from the text"
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
            error={codeError}
            keyboardType="number-pad"
            // These two let the phone offer the code from the message.
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            autoFocus
          />
        )}
      </View>

      {isPublicDemo && !codeSent && (
        <View style={styles.logins}>
          <Button title="Be the shop owner" variant="grey" onPress={() => signInAs(DEMO_OWNER)} />
          <Button title="Be the staff" variant="grey" onPress={() => signInAs(DEMO_STAFF)} />
        </View>
      )}
      {codeSent && filledIn && (
        <AppText style={styles.wait}>
          This is a test, so no text is sent. We filled in the code for you. Tap Continue.
        </AppText>
      )}
      {codeSent && wait > 0 && (
        <AppText tone="muted" style={styles.wait}>
          Send a new code in 0:{String(wait).padStart(2, '0')}
        </AppText>
      )}
      {codeSent && wait === 0 && (
        <Button title="Send a new code" variant="text" onPress={() => sendCode(phone)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: 10 },
  fields: { gap: space.md, marginTop: 26 },
  logins: { gap: space.sm, marginTop: space.lg },
  wait: { marginTop: space.lg },
});
