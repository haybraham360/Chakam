import { addDays, formatDate, formatDay, formatWeekday, lagosDay } from '@chakam/shared';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { DailyReport, ReportPicture } from '@/components/DailyReport';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import type { PosterView } from '@/components/Poster';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState } from '@/components/States';
import { usePrivateScreen } from '@/privacy';
import { useReport, useShop } from '@/queries';
import { sharePicture } from '@/sharePicture';
import { font, space } from '@/theme';

/** Screen 09 */
export default function ReportPage() {
  usePrivateScreen();
  const [today] = useState(() => lagosDay(Date.now()));
  const [day, setDay] = useState(today);
  const { data: report, error, refetch } = useReport(day);
  const { data: shop } = useShop();
  const picture = useRef<PosterView>(null);
  const [failed, setFailed] = useState(false);

  function move(days: number) {
    setFailed(false);
    setDay(addDays(day, days));
  }

  async function share() {
    setFailed(false);
    try {
      await sharePicture(picture, 'Share report');
    } catch {
      setFailed(true);
    }
  }

  const hasPayments = report !== undefined && report.count > 0;
  return (
    <View style={styles.fill}>
      {/* Drawn behind the screen, only so it can be turned into a picture. */}
      {hasPayments && (
        <View
          style={styles.behind}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ReportPicture
            ref={picture}
            report={report}
            shop={shop?.name ?? ''}
            date={formatDate(day)}
          />
        </View>
      )}

      <Screen
        footer={
          hasPayments && (
            <>
              {failed && <ErrorText>We couldn’t make the picture. Try again.</ErrorText>}
              <Button title="Share report" icon="share" variant="grey" onPress={share} />
            </>
          )
        }
      >
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <View style={styles.days}>
            <Arrow label="Earlier day" icon="back" onPress={() => move(-1)} />
            <AppText style={styles.date}>{formatWeekday(day)}</AppText>
            <Arrow
              label="Later day"
              icon="forward"
              disabled={day >= today}
              onPress={() => move(1)}
            />
          </View>
        </View>
        <AppText variant="title" style={styles.title}>
          {formatDay(day)}
        </AppText>
        {report ? (
          hasPayments ? (
            <DailyReport report={report} />
          ) : (
            <EmptyState icon="chart" message="No payments landed on this day." />
          )
        ) : error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Adding up the day" />
        )}
      </Screen>
    </View>
  );
}

type ArrowProps = {
  label: string;
  icon: 'back' | 'forward';
  disabled?: boolean;
  onPress: () => void;
};

function Arrow({ label, icon, disabled = false, onPress }: ArrowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, (pressed || disabled) && styles.faint]}
    >
      <Icon name={icon} size={18} tone="muted" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  behind: { position: 'absolute', top: 0, left: 0, right: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  days: { flexDirection: 'row', alignItems: 'center' },
  date: { fontFamily: font.medium },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  faint: { opacity: 0.35 },
  title: { marginTop: 18, marginBottom: space.sm },
});
