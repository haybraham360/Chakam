import {
  firstName,
  formatNaira,
  formatPaid,
  formatTime,
  leftToPay,
  type OpenSale,
  type Payment,
} from '@chakam/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState } from '@/components/States';
import { matchPayment, useOpenSales, usePayment } from '@/queries';
import { color, font, radius, space } from '@/theme';

const back = () => (router.canGoBack() ? router.back() : router.replace('/sell'));
const NONE = 'none';

/** Screen 15. Staff decide which sale a payment is for. The app never guesses. */
export default function WhichSale() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const payment = usePayment(id);
  const sales = useOpenSales();
  const [error, setError] = useState<string>();

  if (payment.data && sales.data) {
    const { sale } = payment.data;
    if (sale) {
      // Someone else was faster. The refusal says who, if this phone was refused.
      return (
        <Screen footer={<Button title="OK" onPress={back} />}>
          <EmptyState
            icon="check"
            message={error ?? `This payment is already matched to sale #${sale.number}.`}
          />
        </Screen>
      );
    }
    return <Choose payment={payment.data} sales={sales.data} error={error} onError={setError} />;
  }

  const problem = payment.error ?? sales.error;
  return (
    <Screen>
      <BackButton onPress={back} />
      {problem ? (
        <ErrorState
          message={messageFor(problem)}
          onAction={() => Promise.all([payment.refetch(), sales.refetch()])}
        />
      ) : (
        <LoadingState message="Checking this payment" />
      )}
    </Screen>
  );
}

type Props = {
  payment: Payment;
  sales: OpenSale[];
  error?: string;
  onError: (message?: string) => void;
};

function Choose({ payment, sales, error, onError }: Props) {
  // Nothing is chosen at first. A choice already made for them would be a guess.
  const [chosen, setChosen] = useState<string>();
  const amount = formatNaira(payment.amountKobo);

  const fits = (sale: OpenSale) => leftToPay(sale) === payment.amountKobo;
  const exact = sales.filter(fits);
  const choices = [...exact, ...sales.filter((sale) => !fits(sale))];
  const sale = choices.find(({ id }) => id === chosen);

  async function confirm() {
    if (!sale) return back();
    onError(undefined);
    try {
      await matchPayment(payment.id, sale.id);
      router.dismissTo({ pathname: '/sale/[id]', params: { id: sale.id } });
    } catch (problem) {
      onError(messageFor(problem));
    }
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error && <ErrorText>{error}</ErrorText>}
          <Button
            title={
              sale
                ? `Match to sale #${sale.number}`
                : chosen === NONE
                  ? 'Keep as not matched'
                  : 'Choose a sale'
            }
            disabled={!sale && chosen !== NONE}
            onPress={confirm}
          />
        </View>
      }
    >
      <BackButton onPress={back} />
      <AppText variant="title" style={styles.title}>
        Which sale is it?
      </AppText>
      <View style={styles.page}>
        <View style={styles.payment}>
          <Avatar name={payment.senderName} size={56} />
          <View style={styles.flex}>
            <Amount kobo={payment.amountKobo} variant="title" />
            <AppText tone="muted" style={styles.small}>
              {payment.senderName}, {payment.senderBank}, {formatPaid(payment)}
            </AppText>
          </View>
        </View>
        <AppText style={styles.ask}>
          {howMany(exact.length)} waiting for {exact.length === 0 && 'exactly '}
          {amount}.{sales.length > 0 && ' Ask the customer’s name, then choose.'}
        </AppText>
        <View style={styles.page} accessibilityRole="radiogroup">
          {choices.map((choice) => (
            <Choice
              key={choice.id}
              title={`Sale #${choice.number}${choice.note ? `, ${choice.note}` : ''}`}
              detail={`Started ${formatTime(choice.startedAt)}${
                choice.startedBy ? ` by ${firstName(choice.startedBy)}` : ''
              }`}
              needs={fits(choice) ? undefined : `Needs ${formatNaira(leftToPay(choice))}`}
              selected={chosen === choice.id}
              onPress={() => setChosen(choice.id)}
            />
          ))}
          <Choice
            title={sales.length > 0 ? 'None of these' : 'No sale yet'}
            detail="Keep it as not matched"
            selected={chosen === NONE}
            onPress={() => setChosen(NONE)}
          />
        </View>
      </View>
    </Screen>
  );
}

function howMany(count: number) {
  if (count === 0) return 'No sale is';
  if (count === 1) return 'One sale is';
  return `${['Two', 'Three', 'Four', 'Five'][count - 2] ?? count} sales are`;
}

type ChoiceProps = {
  title: string;
  detail: string;
  /** Only when the payment is not the exact amount, so nobody picks it by mistake. */
  needs?: string;
  selected: boolean;
  onPress: () => void;
};

function Choice({ title, detail, needs, selected, onPress }: ChoiceProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={[title, detail, needs].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected && styles.selected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected && <View style={styles.dot} />}
      </View>
      <View style={styles.flex}>
        <AppText style={styles.choiceTitle}>{title}</AppText>
        <AppText tone="muted" style={styles.small}>
          {detail}
        </AppText>
        {needs && (
          <AppText tone="warn" style={styles.small}>
            {needs}
          </AppText>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { marginTop: 18, marginBottom: space.xl },
  page: { gap: space.md },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  small: { fontSize: 15, lineHeight: 21 },
  ask: { marginVertical: space.xs },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: space.lg,
    borderWidth: 2,
    borderColor: color.card,
    borderRadius: radius.card,
    backgroundColor: color.card,
  },
  selected: { borderColor: color.yellow },
  radio: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: color.border,
    borderRadius: 12,
  },
  radioOn: { borderColor: color.yellow },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.yellow },
  choiceTitle: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 },
  footer: { gap: 10 },
  pressed: { opacity: 0.75 },
});
