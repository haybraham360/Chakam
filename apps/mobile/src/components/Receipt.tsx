import { formatDate, formatTime, lagosDay, type Payment } from '@chakam/shared';
import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { Amount } from './Amount';
import { AppText } from './AppText';
import { DetailRow } from './Card';
import { Logo } from './Logo';
import type { PosterView } from './Poster';

type Props = { ref: Ref<PosterView>; payment: Payment; shop: string };

/** The picture that "Share receipt" sends. It has the full date, because it may be read later. */
export function Receipt({ ref, payment, shop }: Props) {
  const { landedAt } = payment;
  return (
    <View ref={ref} collapsable={false} style={styles.picture}>
      <Logo height={26} />
      <View style={styles.top}>
        <AppText tone="muted">Payment received</AppText>
        <Amount kobo={payment.amountKobo} />
        <AppText variant="label">{shop}</AppText>
      </View>
      <View style={styles.rows}>
        <DetailRow label="From" value={payment.senderName} />
        <DetailRow label="Bank" value={payment.senderBank} />
        <DetailRow label="Date" value={formatDate(lagosDay(landedAt))} />
        <DetailRow label="Time" value={formatTime(landedAt)} />
        <DetailRow label="Reference" value={payment.reference} />
      </View>
      <View style={styles.test}>
        <AppText tone="ground" style={styles.testText}>
          Test money. No real payment was made.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  picture: {
    alignItems: 'center',
    gap: space.xl,
    padding: space.xxl,
    backgroundColor: color.ground,
  },
  top: { alignItems: 'center', gap: space.sm },
  rows: {
    alignSelf: 'stretch',
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.card,
    backgroundColor: color.card,
  },
  test: {
    alignSelf: 'stretch',
    padding: space.md,
    borderRadius: radius.input,
    backgroundColor: color.yellow,
  },
  testText: { fontFamily: font.semibold, textAlign: 'center' },
});
