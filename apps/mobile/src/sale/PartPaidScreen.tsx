import { formatNaira, formatTime, leftToPay, type Sale } from '@chakam/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card, DetailRow } from '@/components/Card';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { acceptPart } from '@/queries';
import { color, space } from '@/theme';

type Props = { sale: Sale; onWait: () => void; onLeave: () => void };

/** Screen 14 */
export function PartPaidScreen({ sale, onWait, onLeave }: Props) {
  const [error, setError] = useState<string>();
  const left = formatNaira(leftToPay(sale));
  const received = formatNaira(sale.receivedKobo);
  const total = formatNaira(sale.amountKobo);
  const [payment, ...others] = sale.payments;

  async function accept() {
    setError(undefined);
    try {
      await acceptPart(sale.id);
    } catch (problem) {
      setError(messageFor(problem));
    }
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error && <ErrorText>{error}</ErrorText>}
          <Button title={`Wait for the ${left}`} onPress={onWait} />
          <Button title={`Accept ${received} as full payment`} variant="grey" onPress={accept} />
          <AppText variant="small" tone="muted" style={styles.center}>
            The owner will see who accepted it.
          </AppText>
        </View>
      }
    >
      <BackButton onPress={onLeave} />
      <View style={styles.top}>
        <View style={styles.circle}>
          <Icon name="alert" size={48} tone="ground" weight={2.8} />
        </View>
        <AppText variant="title" style={styles.center}>
          {left} still to come
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {payment && others.length === 0
            ? `${payment.senderName} sent ${received} of ${total}.`
            : `${received} of ${total} has landed.`}
        </AppText>
      </View>
      {/* The words above and below already say this. */}
      <View
        style={styles.bar}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View
          style={[styles.filled, { width: `${(sale.receivedKobo / sale.amountKobo) * 100}%` }]}
        />
      </View>
      <Card>
        <DetailRow label={`Sale #${sale.number}`} value={total} />
        {[...sale.payments].reverse().map(({ id, landedAt, amountKobo }) => (
          <DetailRow
            key={id}
            label={`Received, ${formatTime(landedAt)}`}
            value={formatNaira(amountKobo)}
          />
        ))}
        <DetailRow label="Left to pay" value={left} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 14, marginTop: 6 },
  circle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.warn,
  },
  center: { textAlign: 'center' },
  bar: {
    height: 18,
    marginTop: 26,
    marginBottom: space.lg,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: color.raised,
  },
  filled: { height: 18, borderRadius: 9, backgroundColor: color.warn },
  footer: { gap: 10 },
});
