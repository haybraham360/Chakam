import { formatDay, formatTime, lagosDay } from '@chakam/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { checkConnection } from '@/api';
import { isOffline, useOffline } from '@/connection';
import { refreshMoney, usePayments } from '@/queries';
import { color, font, radius, space } from '@/theme';

import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { ErrorText } from './ErrorText';
import { Icon } from './Icon';
import { PaymentRow } from './PaymentRow';
import { Screen } from './Screen';

/** 2:09 PM, with the day too when it was not today, so nothing old looks new. */
function when(time: string | number) {
  const day = formatDay(lagosDay(time));
  return day === 'Today' ? formatTime(time) : `${day}, ${formatTime(time)}`;
}

function useLastUpdated() {
  const { data, dataUpdatedAt } = usePayments('all');
  return data && `Last updated ${when(dataUpdatedAt)}`;
}

/** Goes above anything saved, so old numbers are never taken for new ones. */
export function OfflineNote() {
  const offline = useOffline();
  const updated = useLastUpdated();
  if (!offline) return null;
  return (
    <View style={styles.note} accessible accessibilityLiveRegion="polite">
      <Icon name="offline" size={20} />
      <AppText variant="small" style={styles.noteText}>
        No internet{updated && `. ${updated}`}
      </AppText>
    </View>
  );
}

/** Screen 22. Takes the place of the Counter, so there is no New sale button to tap. */
export function OfflineCounter() {
  const payments = usePayments('all').data?.pages[0]?.payments.slice(0, 3) ?? [];
  const updated = useLastUpdated();
  const [failed, setFailed] = useState(false);

  async function tryAgain() {
    setFailed(false);
    await checkConnection();
    if (isOffline()) setFailed(true);
    else void refreshMoney();
  }

  return (
    <Screen
      aboveTabs
      footer={
        <View style={styles.footer}>
          {failed && <ErrorText>Still no internet. We’ll keep trying.</ErrorText>}
          <Button title="Try again" onPress={tryAgain} />
        </View>
      }
    >
      <View style={styles.top}>
        <View style={styles.circle}>
          <Icon name="offline" size={34} tone="ground" weight={2.4} />
        </View>
        <View style={styles.when} accessible accessibilityLiveRegion="polite">
          <AppText style={styles.noInternet}>No internet</AppText>
          {updated && (
            <AppText tone="muted" style={styles.updated}>
              {updated}
            </AppText>
          )}
        </View>
      </View>
      <AppText variant="title" style={styles.title}>
        We can’t confirm new payments right now
      </AppText>
      <AppText tone="muted" style={styles.advice}>
        Don’t rely on a customer’s screenshot. Check again when you’re connected.
      </AppText>
      {payments.length > 0 && (
        <>
          <AppText variant="heading" style={styles.before}>
            Before you went offline
          </AppText>
          <Card>
            {payments.map((payment) => (
              <PaymentRow
                key={payment.id}
                id={payment.id}
                name={payment.senderName}
                time={when(payment.landedAt)}
                bank={payment.senderBank}
                kobo={payment.amountKobo}
                status={payment.status}
              />
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 10,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    backgroundColor: color.raised,
  },
  noteText: { flex: 1, fontFamily: font.semibold },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  circle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.text,
  },
  when: { flexShrink: 1, alignItems: 'flex-end' },
  noInternet: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 },
  updated: { fontSize: 15, lineHeight: 21, textAlign: 'right' },
  title: { marginTop: 22 },
  advice: { marginTop: space.md },
  before: { marginTop: 26, marginBottom: 10 },
  footer: { gap: 10 },
});
