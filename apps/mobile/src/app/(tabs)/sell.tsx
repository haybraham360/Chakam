import { firstName, formatNaira, formatTime, leftToPay, speakNaira } from '@chakam/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AccountCard } from '@/components/AccountCard';
import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { OfflineCounter } from '@/components/Offline';
import { PaymentRow } from '@/components/PaymentRow';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useOffline } from '@/connection';
import { useConnected } from '@/live';
import { useOpenSales, usePayments, useShop } from '@/queries';
import { color, font, radius, space } from '@/theme';

export default function Sell() {
  return useOffline() ? <OfflineCounter /> : <Counter />;
}

/** Screen 10 */
function Counter() {
  const { data: shop } = useShop();
  const { data: sales, error, refetch } = useOpenSales();
  const landed = usePayments('all').data?.pages[0]?.payments.slice(0, 3) ?? [];
  const connected = useConnected();
  const now = useNow();

  return (
    <Screen
      aboveTabs
      header={
        <View style={styles.header}>
          <AppText variant="title" numberOfLines={1} style={styles.flex}>
            {shop?.userName ? `Hi, ${firstName(shop.userName)}` : 'Sell'}
          </AppText>
          <View style={styles.pill} accessible accessibilityLiveRegion="polite">
            <View style={[styles.dot, connected && styles.dotOn]} />
            <AppText variant="small" style={styles.pillText}>
              {connected ? 'Connected' : 'Connecting'}
            </AppText>
          </View>
        </View>
      }
      footer={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New sale"
          onPress={() => router.push('/new-sale')}
          style={({ pressed }) => [styles.newSale, pressed && styles.pressed]}
        >
          <Icon name="plus" size={30} tone="ground" weight={3} />
          <AppText
            variant="title"
            tone="ground"
            accessibilityRole="none"
            style={styles.newSaleText}
          >
            New sale
          </AppText>
        </Pressable>
      }
    >
      <View style={styles.page}>
        {shop?.account && (
          <AccountCard
            accountNumber={shop.account.number}
            bank={shop.account.bank}
            shop={shop.name}
          />
        )}

        <AppText variant="heading">Waiting for money</AppText>
        {sales ? (
          <Card>
            {sales.length === 0 && (
              <AppText tone="muted" style={styles.empty}>
                No sales waiting. Tap New sale to start one.
              </AppText>
            )}
            {sales.map((sale) => {
              const left = leftToPay(sale);
              const waited = howLong(now - Date.parse(sale.startedAt));
              const more = sale.status === 'part_paid' ? `${formatNaira(left)} left` : sale.note;
              return (
                <Pressable
                  key={sale.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Sale ${sale.number}, ${speakNaira(sale.amountKobo)}, ${
                    sale.status === 'part_paid' ? `${speakNaira(left)} left, ` : ''
                  }waiting ${waited}`}
                  onPress={() => router.push({ pathname: '/sale/[id]', params: { id: sale.id } })}
                  style={({ pressed }) => [styles.sale, pressed && styles.pressed]}
                >
                  <View style={styles.circle}>
                    <Icon name="clock" tone="yellow" />
                  </View>
                  <View style={styles.flex}>
                    <AppText style={styles.amount}>{formatNaira(sale.amountKobo)}</AppText>
                    <AppText variant="small" tone="muted" numberOfLines={1}>
                      Sale #{sale.number}
                      {more && `, ${more}`}
                    </AppText>
                  </View>
                  <AppText variant="small" tone="muted">
                    {waited}
                  </AppText>
                </Pressable>
              );
            })}
          </Card>
        ) : error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Checking your sales" />
        )}

        {landed.length > 0 && (
          <>
            <AppText variant="heading">Just landed</AppText>
            <Card>
              {landed.map((payment) => (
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
          </>
        )}
      </View>
    </Screen>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function howLong(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'Now';
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: color.raised,
  },
  pillText: { fontFamily: font.semibold },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: color.border },
  dotOn: { backgroundColor: color.landed },
  page: { gap: 14, paddingTop: space.sm },
  empty: { paddingVertical: space.md },
  sale: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
  },
  amount: { fontFamily: font.bold, fontSize: 17, lineHeight: 23 },
  newSale: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    minHeight: 84,
    borderRadius: radius.pill,
    backgroundColor: color.yellow,
  },
  newSaleText: { fontSize: 22, lineHeight: 28, letterSpacing: -0.8 },
  pressed: { opacity: 0.75 },
});
