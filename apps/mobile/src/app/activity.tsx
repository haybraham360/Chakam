import { formatDay, formatTime, lagosDay } from '@chakam/shared';
import { router } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { LoadingState } from '@/components/LoadingState';
import { ErrorState } from '@/components/States';
import { useActivity } from '@/queries';
import { color, space } from '@/theme';

/** Not in the designs. "Activity" on screen 20 opens it. */
export default function ActivityPage() {
  const insets = useSafeAreaInsets();
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } =
    useActivity();
  return (
    <FlatList
      data={data?.pages.flatMap((page) => page.items) ?? []}
      keyExtractor={({ id }) => String(id)}
      renderItem={({ item }) => (
        <View style={styles.row} accessible>
          <AppText>{item.sentence}</AppText>
          <AppText variant="small" tone="muted">
            {formatDay(lagosDay(item.at))}, {formatTime(item.at)}
          </AppText>
        </View>
      )}
      onEndReached={() => {
        if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
      }}
      onEndReachedThreshold={0.5}
      style={styles.list}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xxl },
      ]}
      ListHeaderComponent={
        <>
          <BackButton onPress={() => router.back()} />
          <AppText variant="title" style={styles.title}>
            Activity
          </AppText>
        </>
      }
      ListEmptyComponent={
        error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Finding who did what" />
        )
      }
      ListFooterComponent={
        isFetchNextPageError ? (
          <ErrorState message={messageFor(error)} onAction={() => fetchNextPage()} />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: color.ground },
  content: { flexGrow: 1, paddingHorizontal: space.xl },
  title: { marginTop: 18, marginBottom: space.md },
  row: {
    gap: 2,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.raised,
  },
});
