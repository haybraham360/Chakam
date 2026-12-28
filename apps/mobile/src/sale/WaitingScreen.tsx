import {
  formatNaira,
  groupAccountNumber,
  leftToPay,
  PAID_EARLY_MINUTES,
  type Sale,
  type Shop,
} from '@chakam/shared';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { useOffline } from '@/connection';
import { cancelSale, payAsCustomer, usePayments } from '@/queries';
import { color, font, radius, space } from '@/theme';

type Props = { sale: Sale; shop: Shop; onLeave: () => void };

/** Screen 12. Large enough for a customer to read across the counter. */
export function WaitingScreen({ sale, shop, onLeave }: Props) {
  useKeepAwake();
  const [error, setError] = useState<string>();
  const offline = useOffline();
  const left = leftToPay(sale);
  const unclear = sale.possiblePayments[0];
  // A customer may send the wrong amount. Without this, staff would only see "No money yet".
  const newest = usePayments('not_matched').data?.pages[0]?.payments[0];
  const oldest = Date.parse(sale.startedAt) - PAID_EARLY_MINUTES * 60_000;
  const isNew = newest && newest.landedAt >= sale.startedAt && Date.parse(newest.paidAt) >= oldest;
  const other = isNew ? newest : undefined;
  const toCheck = unclear ?? other;

  async function attempt(work: () => Promise<unknown>) {
    setError(undefined);
    try {
      await work();
    } catch (problem) {
      setError(messageFor(problem));
    }
  }

  const { account } = shop;
  return (
    <Screen
      background="yellow"
      footer={
        <View style={styles.footer}>
          {error && (
            <AppText tone="ground" style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </AppText>
          )}
          {toCheck && (
            <Button
              title={
                unclear
                  ? 'Choose the sale'
                  : `Check ${formatNaira(toCheck.amountKobo)} from ${toCheck.senderName}`
              }
              variant="black"
              onPress={() => router.push({ pathname: '/match/[id]', params: { id: toCheck.id } })}
            />
          )}
          {__DEV__ && account && (
            <Button
              title="Demo: customer pays"
              variant="black"
              onPress={() => attempt(() => payAsCustomer(account.number, left))}
            />
          )}
          {__DEV__ && account && !toCheck && (
            <Button
              title="Demo: pay only part"
              variant="text"
              onBright
              onPress={() =>
                attempt(() => payAsCustomer(account.number, Math.ceil((left * 0.6) / 100) * 100))
              }
            />
          )}
          {sale.status === 'waiting' && (
            <Button
              title="Cancel sale"
              variant="text"
              onBright
              onPress={() => attempt(() => cancelSale(sale.id).then(onLeave))}
            />
          )}
        </View>
      }
    >
      <StatusBar style="dark" />
      <View style={styles.header}>
        <BackButton onBright onPress={onLeave} />
        <AppText variant="heading" tone="ground">
          Sale #{sale.number}
        </AppText>
        <View style={styles.balance} />
      </View>

      <View style={styles.ask}>
        <AppText tone="ground" style={styles.medium}>
          Ask the customer to send
        </AppText>
        <Amount kobo={left} variant="hero" tone="ground" />
        {sale.receivedKobo > 0 && (
          <AppText tone="ground" style={styles.medium}>
            {formatNaira(sale.receivedKobo)} of {formatNaira(sale.amountKobo)} has already landed.
          </AppText>
        )}
      </View>

      {account && (
        <View style={styles.panel}>
          <AppText tone="muted">to this account</AppText>
          <AppText
            variant="title"
            numberOfLines={1}
            adjustsFontSizeToFit
            accessibilityLabel={account.number.split('').join(' ')}
            style={styles.number}
          >
            {groupAccountNumber(account.number)}
          </AppText>
          <AppText style={[styles.medium, styles.center]}>
            {account.bank}, {shop.name}
          </AppText>
        </View>
      )}

      <View style={styles.status} accessibilityLiveRegion="polite">
        <Icon
          name={offline ? 'offline' : unclear ? 'alert' : 'clock'}
          size={46}
          tone="ground"
          weight={2.4}
        />
        <AppText variant="title" tone="ground" style={styles.statusTitle}>
          {offline ? 'No internet' : unclear ? 'Which sale is it?' : 'No money yet'}
        </AppText>
        <AppText tone="ground" style={[styles.medium, styles.center]}>
          {offline
            ? 'We can’t see new payments. Don’t hand over the goods, and don’t rely on a screenshot. We’ll check again when you’re connected.'
            : unclear
              ? `${formatNaira(unclear.amountKobo)} from ${unclear.senderName} landed. Choose which sale it is for. Don’t hand over the goods yet.`
              : 'Don’t hand over the goods. This screen turns green when it lands.'}
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // As wide as the back button, so the title sits in the middle.
  balance: { width: 44 },
  ask: { alignItems: 'center', gap: 10, marginTop: 26 },
  medium: { fontFamily: font.medium },
  center: { textAlign: 'center' },
  panel: {
    alignItems: 'center',
    gap: 10,
    marginTop: 26,
    paddingHorizontal: space.lg,
    paddingVertical: 26,
    borderRadius: radius.panel,
    backgroundColor: color.ground,
  },
  number: { fontSize: 34, lineHeight: 42, letterSpacing: -1.2 },
  status: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: space.xl,
  },
  statusTitle: { fontSize: 21, lineHeight: 26, letterSpacing: -0.7 },
  footer: { gap: 10 },
  error: { textAlign: 'center', marginBottom: space.sm, fontFamily: font.semibold },
});
