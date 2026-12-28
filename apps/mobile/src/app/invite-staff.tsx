import { newInviteSchema } from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { inviteStaff } from '@/queries';
import { space } from '@/theme';

type Errors = { name?: string; phone?: string; form?: string };

/** Not in the designs. "Invite staff" on screen 21 opens it. */
export default function InviteStaff() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  async function send() {
    const { shape } = newInviteSchema;
    const problems: Errors = {
      name: shape.name.safeParse(name).success ? undefined : 'Enter their full name.',
      phone: shape.phone.safeParse(phone).success
        ? undefined
        : 'Enter a Nigerian mobile number, like 0803 555 0142.',
    };
    setErrors(problems);
    if (problems.name || problems.phone) return;
    try {
      await inviteStaff({ name, phone });
      router.back();
    } catch (error) {
      setErrors({ form: messageFor(error) });
    }
  }

  return (
    <Screen
      footer={
        <>
          {errors.form && <ErrorText>{errors.form}</ErrorText>}
          <Button title="Save invite" onPress={send} />
        </>
      }
    >
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        Invite staff
      </AppText>
      <AppText tone="muted">
        They join by signing in to Chakam with this number within 48 hours. No text is sent in this
        demo, so tell them yourself.
      </AppText>
      <View style={styles.fields}>
        <TextField
          label="Their full name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          placeholder="Blessing Ade"
          autoCapitalize="words"
          maxLength={80}
        />
        <TextField
          label="Their phone number"
          value={phone}
          onChangeText={setPhone}
          error={errors.phone}
          placeholder="0803 555 0142"
          keyboardType="phone-pad"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: 10 },
  fields: { gap: space.md, marginTop: 26 },
});
