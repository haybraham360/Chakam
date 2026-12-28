import {
  formatDay,
  formatNaira,
  formatTime,
  lagosDay,
  speakNaira,
  type Payment,
  type PaymentFilter,
  type PaymentPage,
} from '@chakam/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { useTabBarSpace } from '@/components/FloatingTabBar';
import { LoadingState } from '@/components/LoadingState';
import { OfflineNote } from '@/components/Offline';
import { PaymentRow } from '@/components/PaymentRow';
import { EmptyState, ErrorState } from '@/components/States';
import { usePayments } from '@/queries';
import { color, font, radius, space } from '@/theme';

const filters = [
  { key: 'all', label: 'All' },
  { key: 'not_matched', label: 'Not matched' },
  { key: 'part_paid', label: 'Part paid' },
] as const;

/** Screen 07 */
export default function Payments() {
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<PaymentFilter>('all');

  return (
    <View style={[styles.screen, { paddingTop: insets.top + space.md }]}>
      <AppText variant="title" style={styles.title}>
        Payments
      </AppText>
      <View style={styles.filters} accessibilityRole="tablist">
        {filters.map(({ key, label }) => {
          const selected = key === filter;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setFilter(key)}
              style={[styles.filter, selected && styles.selected]}
            >
              <AppText tone={selected ? 'ground' : 'text'} style={styles.filterText}>
                {label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.offline}>
        <OfflineNote />
      </View>
      {/* The key gives each filter its own list, starting at the top. */}
      <PaymentList key={filter} filter={filter} />
    </View>
  );
}

type Item =
  | { type: 'day'; key: string; title: string; totalKobo: number }
  | { type: 'payment'; key: string; payment: Payment; first: boolean; last: boolean };

/** One flat list of headings and rows, because a long list only stays smooth if it is flat. */
function toItems(pages: PaymentPage[]): Item[] {
  // The newest page has the newest totals, so it wins.
  const totals = new Map(
    pages.toReversed().flatMap(({ days }) => days.map((d) => [d.day, d.totalKobo] as const)),
  );
  const payments = pages.flatMap((page) => page.payments);
  return payments.flatMap((payment, index): Item[] => {
    const day = lagosDay(payment.landedAt);
    const above = payments[index - 1];
    const below = payments[index + 1];
    const first = !above || lagosDay(above.landedAt) !== day;
    const last = !below || lagosDay(below.landedAt) !== day;
    const row: Item = { type: 'payment', key: payment.id, payment, first, last };
    if (!first) return [row];
    const heading = { title: formatDay(day), totalKobo: totals.get(day) ?? 0 };
    return [{ type: 'day', key: day, ...heading }, row];
  });
}

const renderItem = ({ item }: { item: Item }) =>
  item.type === 'day' ? (
    <View
      style={styles.day}
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${item.title}, ${speakNaira(item.totalKobo)}`}
    >
      <AppText variant="heading" accessibilityRole="none">
        {item.title}
      </AppText>
      <AppText variant="title" accessibilityRole="none" numberOfLines={1} style={styles.dayTotal}>
        {formatNaira(item.totalKobo)}
      </AppText>
    </View>
  ) : (
    <View style={[styles.row, item.first && styles.firstRow, item.last && styles.lastRow]}>
      <PaymentRow
        id={item.payment.id}
        name={item.payment.senderName}
        time={formatTime(item.payment.landedAt)}
        bank={item.payment.senderBank}
        kobo={item.payment.amountKobo}
        status={item.payment.status}
      />
    </View>
  );

function PaymentList({ filter }: { filter: PaymentFilter }) {
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } =
    usePayments(filter);
  const bottom = useTabBarSpace();
  const [pulled, setPulled] = useState(false);

  // Remember how many pages the person has scrolled to, instead of fetching at once. A refresh and
  // the next page cannot load together, so whichever comes second waits its turn.
  const loaded = data?.pages.length ?? 0;
  const [wanted, setWanted] = useState(1);
  const loadMore = loaded < wanted && hasNextPage && !isFetching && !isFetchNextPageError;
  useEffect(() => {
    if (loadMore) void fetchNextPage();
  }, [loadMore, fetchNextPage]);

  async function pull() {
    setPulled(true);
    await refetch();
    setPulled(false);
  }

  if (!data) {
    return error ? (
      <View style={styles.message}>
        <ErrorState message={messageFor(error)} onAction={refetch} />
      </View>
    ) : (
      <LoadingState message="Checking your payments" />
    );
  }

  return (
    <FlatList
      data={toItems(data.pages)}
      renderItem={renderItem}
      keyExtractor={(item) => item.key}
      contentContainerStyle={[styles.list, { paddingBottom: bottom }]}
      onEndReached={() => setWanted(loaded + 1)}
      onEndReachedThreshold={1}
      refreshControl={
        <RefreshControl
          refreshing={pulled}
          onRefresh={pull}
          tintColor={color.text}
          colors={[color.ground]}
        />
      }
      ListEmptyComponent={
        filter === 'all' ? (
          <EmptyState
            message="No payments yet. Share your account number to get started."
            action="Show my number"
            onAction={() => router.push('/account-number')}
          />
        ) : (
          <EmptyState
            icon="check"
            message={
              filter === 'part_paid' ? 'No part-paid payments.' : 'Every payment has its sale.'
            }
          />
        )
      }
      ListFooterComponent={
        isFetchNextPageError ? (
          <ErrorState message={messageFor(error)} onAction={fetchNextPage} />
        ) : hasNextPage ? (
          <LoadingState message="Loading more" />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  title: { paddingHorizontal: space.xl, marginTop: space.sm },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingTop: 18,
    paddingBottom: space.sm,
  },
  filter: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 17,
    borderRadius: radius.pill,
    backgroundColor: color.raised,
  },
  selected: { backgroundColor: color.text },
  filterText: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
  offline: { paddingHorizontal: space.xl },
  message: { paddingHorizontal: space.xl },
  list: { flexGrow: 1, paddingHorizontal: space.xl },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  dayTotal: { flexShrink: 1, fontSize: 17, lineHeight: 24, letterSpacing: -0.6 },
  // Together these look like one card for each day.
  row: { paddingHorizontal: space.lg, backgroundColor: color.card },
  firstRow: {
    paddingTop: space.sm,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  lastRow: {
    paddingBottom: space.sm,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
});
