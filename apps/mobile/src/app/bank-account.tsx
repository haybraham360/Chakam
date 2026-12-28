import { BANKS, isTestAccount } from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { AskPin } from '@/components/AskPin';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { saveBankAccount } from '@/queries';
import { color, font, space } from '@/theme';

type Bank = (typeof BANKS)[number];

/** Not in the designs. Withdrawals need somewhere to go. */
export default function BankAccountPage() {
  const [bank, setBank] = useState<Bank>(BANKS[0]);
  // Filled in for them, so nobody is ever asked for a real one.
  const [number, setNumber] = useState('000 000 4321');
  const [error, setError] = useState<string>();
  const [approving, setApproving] = useState(false);

  function next() {
    const digits = number.replace(/\s/g, '');
    if (!/^\d{10}$/.test(digits)) return setError('An account number has 10 digits.');
    if (!isTestAccount(digits)) {
      return setError('Use a test number that starts with 000 000, never your real one.');
    }
    setError(undefined);
    setApproving(true);
  }

  async function save(pin: string) {
    try {
      await saveBankAccount({ bankCode: bank.code, accountNumber: number, pin });
      router.back();
    } catch (problem) {
      return messageFor(problem);
    }
  }

  if (approving) {
    return (
      <AskPin
        title="Enter your PIN"
        message={`Withdrawals will go to ${bank.name}, ending ${number.replace(/\s/g, '').slice(-4)}.`}
        button="Save bank account"
        onBack={() => setApproving(false)}
        onPin={save}
      />
    );
  }

  return (
    <Screen footer={<Button title="Continue" onPress={next} />}>
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        Your bank account
      </AppText>
      <View style={styles.fields}>
        <View style={styles.banks} accessibilityRole="radiogroup">
          {BANKS.map((option) => {
            const selected = option.code === bank.code;
            return (
              <Pressable
                key={option.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={option.name}
                onPress={() => setBank(option)}
                style={[styles.bank, selected && styles.selected]}
              >
                <AppText tone={selected ? 'ground' : 'text'} style={styles.bankName}>
                  {option.name}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        <TextField
          label="Account number"
          value={number}
          onChangeText={setNumber}
          error={error}
          keyboardType="number-pad"
          maxLength={12}
        />
        <AppText tone="muted">
          This is a demo. Use a test number like the one shown, never your real one. A new account
          has to wait before money can go to it, which keeps yours safe if your phone is stolen.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: space.xl },
  fields: { gap: space.lg },
  banks: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  bank: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: color.raised,
  },
  selected: { backgroundColor: color.yellow },
  bankName: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
});
