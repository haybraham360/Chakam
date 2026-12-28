import { formatNaira, formatTime, speakNaira } from '@chakam/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AccountCard } from '@/components/AccountCard';
import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { PaymentRow } from '@/components/PaymentRow';
import { RoundAction } from '@/components/RoundAction';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { TestMoney } from '@/components/TestMoney';
import { useBalance, usePayments, useShop } from '@/queries';
import { color, font, radius, space } from '@/theme';

const LATEST = 3;
const openNumber = () => router.push('/account-number');
const openWithdraw = () => router.push({ pathname: '/soon', params: { title: 'Withdraw' } });
const openReport = () => router.push({ pathname: '/soon', params: { title: 'Today’s report' } });

/** Screen 06 */
export default function Home() {
  const { data: shop } = useShop();
  const balance = useBalance();
  const payments = usePayments('all');

  if (!shop) return null;
  const latest = payments.data?.pages[0]?.payments.slice(0, LATEST);
  const error = balance.error ?? payments.error;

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
      {balance.data && latest ? (
        <>
          <View style={styles.today}>
            <AppText style={styles.received}>Received today</AppText>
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
              onPress={() => router.push('/new-sale')}
            />
            <RoundAction onGlow icon="down" label="Withdraw" onPress={openWithdraw} />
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
              onPress={openWithdraw}
              style={({ pressed }) => [styles.withdraw, pressed && styles.pressed]}
            >
              <AppText tone="muted" style={styles.flex}>
                Ready to withdraw
              </AppText>
              <AppText variant="title" numberOfLines={1} style={styles.available}>
                {formatNaira(balance.data.availableKobo)}
              </AppText>
              <Icon name="forward" size={18} tone="muted" />
            </Pressable>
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
