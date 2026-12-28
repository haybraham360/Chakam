import {
  formatDay,
  formatNaira,
  formatTime,
  lagosDay,
  mostToWithdraw,
  SMALLEST_WITHDRAWAL,
  type BankAccount,
  type WithdrawalSetup,
} from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { Keypad } from '@/components/Keypad';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useOffline } from '@/connection';
import { usePrivateScreen } from '@/privacy';
import { useWithdrawalSetup } from '@/queries';
import { color, font, radius, space } from '@/theme';
import { deleteDigit, typeAmount } from '@/typeAmount';
import { DemoBank } from '@/withdraw/DemoBank';

const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

/** Screen 16 */
export default function Withdraw() {
  usePrivateScreen();
  const { data: setup, error, refetch } = useWithdrawalSetup();
  if (setup) return <ChooseAmount setup={setup} />;
  return (
    <Screen>
      <BackButton onPress={back} />
      {error ? (
        <ErrorState message={messageFor(error)} onAction={refetch} />
      ) : (
        <LoadingState message="Checking your balance" />
      )}
    </Screen>
  );
}

const readyAt = ({ readyAt: at }: BankAccount) => `${formatDay(lagosDay(at))}, ${formatTime(at)}`;

/** Says it before they continue. The server checks it all again. */
function problemWith(kobo: number, setup: WithdrawalSetup): string | undefined {
  const most = mostToWithdraw(setup);
  const fee = formatNaira(setup.feeKobo);
  if (kobo < SMALLEST_WITHDRAWAL) {
    return `The smallest withdrawal is ${formatNaira(SMALLEST_WITHDRAWAL)}.`;
  }
  if (kobo <= most) return undefined;
  if (setup.leftTodayKobo === most) {
    return `You can withdraw ${formatNaira(most)} more today.`;
  }
  return `You can withdraw up to ${formatNaira(most)} after the ${fee} fee.`;
}

function ChooseAmount({ setup }: { setup: WithdrawalSetup }) {
  const [kobo, setKobo] = useState(0);
  const [error, setError] = useState<string>();
  const { bankAccount } = setup;
  const offline = useOffline();

  function change(next: number) {
    setError(undefined);
    // Far above any limit. It only keeps the number on the screen.
    if (next < 100_000_000_000) setKobo(next);
  }

  function next() {
    const problem = problemWith(kobo, setup);
    setError(problem);
    if (!problem) router.push({ pathname: '/withdraw/approve', params: { amount: kobo } });
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {bankAccount && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${bankAccount.bank}, ending ${bankAccount.last4}. ${formatNaira(setup.feeKobo)} fee. Change bank account`}
              onPress={() => router.push('/bank-account')}
              style={({ pressed }) => [styles.bank, pressed && styles.pressed]}
            >
              <View style={styles.circle}>
                <Icon name="bank" />
              </View>
              <View style={styles.flex}>
                <AppText variant="label">{bankAccount.bank}</AppText>
                <AppText variant="small" tone="muted">
                  Ending {bankAccount.last4}
                </AppText>
              </View>
              <AppText style={styles.fee}>{formatNaira(setup.feeKobo)} fee</AppText>
            </Pressable>
          )}
          <Keypad
            corner="00"
            onDigits={(digits) => change(typeAmount(kobo, digits))}
            onDelete={() => change(deleteDigit(kobo))}
          />
          {__DEV__ && <DemoBank />}
          {offline && <ErrorText>No internet. You can withdraw when you’re connected.</ErrorText>}
          {bankAccount ? (
            <Button
              title={bankAccount.ready ? 'Continue' : `Ready ${readyAt(bankAccount)}`}
              disabled={!bankAccount.ready || offline}
              onPress={next}
            />
          ) : (
            <Button title="Add your bank account" onPress={() => router.push('/bank-account')} />
          )}
        </View>
      }
    >
      <View style={styles.header}>
        <BackButton onPress={back} />
        <AppText variant="heading">Withdraw</AppText>
        <View style={styles.balance} />
      </View>
      <View style={styles.middle}>
        <Amount kobo={kobo} variant="hero" tone={kobo === 0 ? 'muted' : 'text'} />
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <AppText tone="muted" style={styles.center}>
            {bankAccount && !bankAccount.ready
              ? 'This bank account is new. The wait keeps your money safe if your phone is stolen.'
              : `${formatNaira(setup.availableKobo)} ready to withdraw`}
          </AppText>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  balance: { width: 44 },
  middle: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    paddingVertical: space.lg,
  },
  footer: { gap: space.sm },
  bank: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
    borderRadius: radius.card,
    backgroundColor: color.card,
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
  },
  fee: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
  pressed: { opacity: 0.75 },
});
