import { formatNaira, type BankAccount, type WithdrawalSetup } from '@chakam/shared';
import { randomUUID } from 'expo-crypto';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError, messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card, DetailRow } from '@/components/Card';
import { ErrorText } from '@/components/ErrorText';
import { Keypad, PinDots } from '@/components/Keypad';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { EmptyState } from '@/components/States';
import { useOffline } from '@/connection';
import { createWithdrawal, useWithdrawalSetup } from '@/queries';
import { space } from '@/theme';

const RETRY_MS = 3000;
/** After this it is never sent again. Money leaving long after the tap would be a surprise. */
const STOP_AFTER = 60_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function Approve() {
  const amountKobo = Number(useLocalSearchParams<{ amount: string }>().amount);
  const { data: setup } = useWithdrawalSetup();
  const { bankAccount } = setup ?? {};
  if (!setup || !bankAccount || !amountKobo) return <Redirect href="/withdraw" />;
  return <EnterPin amountKobo={amountKobo} setup={setup} bankAccount={bankAccount} />;
}

type Props = { amountKobo: number; setup: WithdrawalSetup; bankAccount: BankAccount };

/** Screen 17 */
function EnterPin({ amountKobo, ...latest }: Props) {
  // Made when the screen opens. Every tap and every retry here is the same withdrawal.
  const [key] = useState(() => randomUUID());
  // What they approve is what they saw when it opened, even if something changes meanwhile.
  const [{ bankAccount, setup }] = useState(latest);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const offline = useOffline();

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);

  async function approve() {
    setError(undefined);
    let lostReply = false;
    const tapped = Date.now();
    while (open.current) {
      try {
        const { id } = await createWithdrawal(
          { amountKobo, bankAccountId: bankAccount.id, pin },
          key,
        );
        if (!open.current) return;
        // So Back goes Home, not to a screen that could start another one.
        router.dismissAll();
        router.push({ pathname: '/withdraw/[id]', params: { id } });
        return;
      } catch (problem) {
        if (problem instanceof ApiError && problem.status < 500) {
          setChecking(false);
          setPin('');
          setError(
            // This refusal is about too many tries, so it says nothing about the try whose reply was lost.
            lostReply && problem.status === 429
              ? `${problem.message} Look on Home to see if your withdrawal went through.`
              : messageFor(problem),
          );
          return;
        }
        // No answer is not a no. Ask again with the same key for a short time.
        lostReply = true;
        setChecking(true);
        await wait(RETRY_MS);
        // The clock also catches a phone that slept through the wait.
        if (Date.now() - tapped > STOP_AFTER) return setGaveUp(true);
      }
    }
  }

  if (gaveUp) {
    return (
      <Screen footer={<Button title="Go to Home" onPress={() => router.dismissTo('/home')} />}>
        <View style={styles.checking} accessibilityLiveRegion="polite">
          <EmptyState
            icon="offline"
            message="We don’t know if your withdrawal went through. We’ve stopped trying, so it won’t be sent later. When you’re connected, look on Home before you start another one."
          />
        </View>
      </Screen>
    );
  }
  if (checking) {
    return (
      <Screen>
        <View style={styles.checking} accessibilityLiveRegion="polite">
          {/* In its own box, so it does not push the words below to the bottom. */}
          <View>
            <LoadingState message="We’re checking your withdrawal" />
          </View>
          <AppText tone="muted" style={styles.center}>
            Your internet dropped before we got an answer. We’ll keep checking for a minute. Don’t
            start another one.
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
          {offline && <ErrorText>No internet. You can withdraw when you’re connected.</ErrorText>}
          <Button
            title={`Withdraw ${formatNaira(amountKobo)}`}
            disabled={pin.length < 4 || offline}
            onPress={approve}
          />
        </View>
      }
    >
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        Approve withdrawal
      </AppText>
      <Card>
        <DetailRow label="You receive" value={formatNaira(amountKobo)} />
        <DetailRow label="Fee" value={formatNaira(setup.feeKobo)} />
        <DetailRow label="Leaves your balance" value={formatNaira(amountKobo + setup.feeKobo)} />
        <DetailRow label="To" value={`${bankAccount.bank}, ending ${bankAccount.last4}`} />
      </Card>
      <View style={styles.pin}>
        <AppText variant="heading" style={styles.center}>
          Enter your PIN
        </AppText>
        <PinDots filled={pin.length} />
        {error && <ErrorText>{error}</ErrorText>}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: space.xl },
  center: { textAlign: 'center' },
  pin: { flexGrow: 1, justifyContent: 'center', gap: 18, paddingVertical: space.xl },
  footer: { gap: 10 },
  checking: { flexGrow: 1, justifyContent: 'center', gap: space.lg },
});
