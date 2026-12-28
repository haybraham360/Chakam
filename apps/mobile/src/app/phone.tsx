import { codeSchema, phoneSchema } from '@chakam/shared';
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

  async function sendCode() {
    const parsed = phoneSchema.safeParse(phone);
    if (!parsed.success) {
      setPhoneError('Enter a Nigerian mobile number, like 0803 555 0142.');
      return;
    }
    setPhoneError(undefined);
    setCodeError(undefined);
    try {
      const testCode = await requestCode(parsed.data);
      setCode(testCode ?? '');
      setFilledIn(testCode !== undefined);
      setCodeSent(true);
      setWait(WAIT_SECONDS);
    } catch (error) {
      setPhoneError(messageFor(error));
    }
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
    <Screen footer={<Button title="Continue" onPress={codeSent ? checkCode : sendCode} />}>
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        What’s your number?
      </AppText>
      <AppText tone="muted">We’ll text you a 6-digit code to sign in.</AppText>

      <View style={styles.fields}>
        <TextField
          label="Phone number"
          value={phone}
          onChangeText={(text) => {
            setPhone(text);
            // A code only works for the number it was sent to.
            setCodeSent(false);
          }}
          error={phoneError}
          placeholder="0803 555 0142"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          autoFocus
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
        <Button title="Send a new code" variant="text" onPress={sendCode} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: 10 },
  fields: { gap: space.md, marginTop: 26 },
  wait: { marginTop: space.lg },
});
