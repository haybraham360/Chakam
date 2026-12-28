import {
  formatDay,
  formatNaira,
  formatTime,
  lagosDay,
  speakNaira,
  type Withdrawal,
} from '@chakam/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AccountCard } from '@/components/AccountCard';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { OfflineNote } from '@/components/Offline';
import { PaymentRow } from '@/components/PaymentRow';
import { RoundAction } from '@/components/RoundAction';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { TestMoney } from '@/components/TestMoney';
import { useOffline } from '@/connection';
import { usePrivateScreen } from '@/privacy';
import { useBalance, usePayments, useShop, useWithdrawals } from '@/queries';
import { color, font, radius, space } from '@/theme';

const LATEST = 3;
const openNumber = () => router.push('/account-number');
const openWithdraw = () => router.push('/withdraw');
const openReport = () => router.push('/report');

/** Screen 06 */
export default function Home() {
  usePrivateScreen();
  const { data: shop } = useShop();
  const balance = useBalance();
  const payments = usePayments('all');
  const offline = useOffline();

  if (!shop) return null;
  const latest = payments.data?.pages[0]?.payments.slice(0, LATEST);
  const error = balance.error ?? payments.error;
  const day = formatDay(lagosDay(balance.dataUpdatedAt));

  return (
    <Screen
      background="glow"
      aboveTabs
      header={
        <View style={styles.header}>
          <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no">
            <AppText tone="ground" allowFontScaling={false} style={styles.letter}>
              {Array.from(shop.name)[0]?.toUpperCase()}
            </AppText>
          </View>
          <AppText variant="label" accessibilityRole="header" numberOfLines={2} style={styles.flex}>
            {shop.name}
          </AppText>
          <TestMoney />
        </View>
      }
    >
      <OfflineNote />
      {balance.data && latest ? (
        <>
          <View style={styles.today}>
            <AppText style={styles.received}>
              {/* A saved total may be from an earlier day. */}
              Received {day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : `on ${day}`}
            </AppText>
            <Amount kobo={balance.data.today.totalKobo} />
            <AppText>
              {balance.data.today.count === 1
                ? '1 payment'
                : `${balance.data.today.count} payments`}
            </AppText>
          </View>

          <View style={styles.actions}>
            <RoundAction
              onGlow
              icon="plus"
              label="New sale"
              disabled={offline}
              onPress={() => router.push('/new-sale')}
            />
            <RoundAction
              onGlow
              icon="down"
              label="Withdraw"
              disabled={offline}
              onPress={openWithdraw}
            />
            <RoundAction onGlow icon="share" label="My number" onPress={openNumber} />
            <RoundAction onGlow icon="chart" label="Report" onPress={openReport} />
          </View>

          <View style={styles.cards}>
            {shop.account ? (
              <AccountCard
                accountNumber={shop.account.number}
                bank={shop.account.bank}
                shop={shop.name}
              />
            ) : (
              <Card>
                <AppText style={styles.note}>Creating your account number.</AppText>
              </Card>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Ready to withdraw: ${speakNaira(balance.data.availableKobo)}`}
              accessibilityState={{ disabled: offline }}
              disabled={offline}
              onPress={openWithdraw}
              style={({ pressed }) => [styles.withdraw, pressed && styles.pressed]}
            >
              <AppText tone="muted" style={styles.flex}>
                Ready to withdraw
              </AppText>
              <AppText variant="title" numberOfLines={1} style={styles.available}>
                {formatNaira(balance.data.availableKobo)}
              </AppText>
              {!offline && <Icon name="forward" size={18} tone="muted" />}
            </Pressable>
            <LatestWithdrawal />
            <Card>
              {latest.length === 0 && (
                <AppText style={styles.note}>
                  No payments yet. Share your account number to get started.
                </AppText>
              )}
              {latest.map((payment) => (
                <PaymentRow
                  key={payment.id}
                  id={payment.id}
                  name={payment.senderName}
                  time={formatTime(payment.landedAt)}
                  bank={payment.senderBank}
                  kobo={payment.amountKobo}
                  status={payment.status}
                />
              ))}
            </Card>
          </View>
        </>
      ) : error ? (
        <ErrorState
          message={messageFor(error)}
          onAction={() => Promise.all([balance.refetch(), payments.refetch()])}
        />
      ) : (
        <LoadingState message="Checking your payments" />
      )}
    </Screen>
  );
}

const outcome: Record<Withdrawal['status'], (bank: string) => string> = {
  created: (bank) => `On the way to ${bank}`,
  processing: (bank) => `On the way to ${bank}`,
  success: (bank) => `Arrived in ${bank}`,
  failed: () => 'Back in your balance',
  reversed: () => 'Back in your balance',
};
const DAY = 24 * 60 * 60_000;

/** The way back to a withdrawal after closing it. Gone a day after it ends. */
function LatestWithdrawal() {
  const { data, dataUpdatedAt } = useWithdrawals();
  const latest = data?.[0];
  if (!latest) return null;
  const { id, amountKobo, status, bank } = latest;
  const ended = latest.returnedAt ?? latest.arrivedAt;
  if (ended && dataUpdatedAt - Date.parse(ended) > DAY) return null;
  const words = outcome[status](bank);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Withdrawal, ${speakNaira(amountKobo)}. ${words}`}
      onPress={() => router.push({ pathname: '/withdraw/[id]', params: { id } })}
      style={({ pressed }) => [styles.withdraw, pressed && styles.pressed]}
    >
      <Icon name="bank" tone={status === 'failed' || status === 'reversed' ? 'warn' : 'text'} />
      <View style={styles.flex}>
        <AppText variant="label">{formatNaira(amountKobo)} withdrawal</AppText>
        <AppText variant="small" tone="muted">
          {words}
        </AppText>
      </View>
      <Icon name="forward" size={18} tone="muted" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.yellow,
  },
  letter: { fontFamily: font.display, fontSize: 17, lineHeight: 22 },
  today: { alignItems: 'center', gap: space.sm, marginTop: 18 },
  received: { fontFamily: font.medium },
  actions: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 26, marginBottom: 24 },
  cards: { gap: space.md },
  withdraw: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: 18,
    paddingVertical: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.card,
  },
  available: { flexShrink: 1, fontSize: 18, lineHeight: 24, letterSpacing: -0.6 },
  note: { paddingVertical: space.md },
  pressed: { opacity: 0.75 },
});
