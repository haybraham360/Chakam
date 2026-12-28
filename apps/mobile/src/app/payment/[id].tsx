import {
  firstName,
  formatDay,
  formatPaid,
  formatTime,
  lagosDay,
  type Payment,
} from '@chakam/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card, DetailRow } from '@/components/Card';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import type { PosterView } from '@/components/Poster';
import { Receipt } from '@/components/Receipt';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { statuses } from '@/components/StatusLabel';
import { usePayment, useShop } from '@/queries';
import { sharePicture } from '@/sharePicture';
import { color, font, space } from '@/theme';

const back = () => (router.canGoBack() ? router.back() : router.replace('/payments'));

/** Screen 08 */
export default function PaymentDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: payment, error, refetch } = usePayment(id);

  if (payment) return <Details payment={payment} />;
  return (
    <Screen>
      <BackButton onPress={back} />
      {error ? (
        <ErrorState message={messageFor(error)} onAction={refetch} />
      ) : (
        <LoadingState message="Checking this payment" />
      )}
    </Screen>
  );
}

function Details({ payment }: { payment: Payment }) {
  const { data: shop } = useShop();
  const receipt = useRef<PosterView>(null);
  const [failed, setFailed] = useState(false);
  const { landedAt, paidAt, sale } = payment;

  async function share() {
    setFailed(false);
    try {
      await sharePicture(receipt, 'Share receipt');
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={styles.fill}>
      {/* Drawn behind the screen, only so it can be turned into a picture. */}
      <View
        style={styles.behind}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Receipt ref={receipt} payment={payment} shop={shop?.name ?? ''} />
      </View>

      <Screen
        footer={
          <View style={styles.footer}>
            {payment.status === 'not_matched' && (
              <Button
                title="Choose its sale"
                onPress={() => router.push({ pathname: '/match/[id]', params: { id: payment.id } })}
              />
            )}
            {payment.status === 'part_paid' && sale && (
              <Button
                title={`See sale #${sale.number}`}
                onPress={() => router.push({ pathname: '/sale/[id]', params: { id: sale.id } })}
              />
            )}
            {failed && <ErrorText>We couldn’t make the receipt. Try again.</ErrorText>}
            <Button title="Share receipt" icon="share" variant="grey" onPress={share} />
          </View>
        }
      >
        <BackButton onPress={back} />
        <View style={styles.top}>
          <Avatar name={payment.senderName} size={84} />
          <Amount kobo={payment.amountKobo} />
          <AppText variant="heading" style={styles.name}>
            {payment.senderName}
          </AppText>
          <View style={styles.landed}>
            <Icon name="check" size={18} tone="ground" weight={3} />
            <AppText tone="ground" style={styles.landedText}>
              Money has landed
            </AppText>
          </View>
        </View>
        <Card>
          <DetailRow label="Bank" value={payment.senderBank} />
          <DetailRow
            label="Time"
            value={`${formatDay(lagosDay(landedAt))}, ${formatTime(landedAt)}`}
          />
          {lagosDay(paidAt) !== lagosDay(landedAt) && (
            <DetailRow label="Customer paid" value={formatPaid(payment)} />
          )}
          <DetailRow
            label="Sale"
            value={sale ? `#${sale.number}` : statuses[payment.status].word}
          />
          {sale?.startedBy && <DetailRow label="Confirmed to" value={firstName(sale.startedBy)} />}
          <DetailRow label="Reference" value={payment.reference} />
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  footer: { gap: 10 },
  behind: { position: 'absolute', top: 0, left: 0, right: 0 },
  top: { alignItems: 'center', gap: 14, marginTop: space.sm, marginBottom: 28 },
  name: { textAlign: 'center' },
  landed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: color.landed,
  },
  landedText: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
});
