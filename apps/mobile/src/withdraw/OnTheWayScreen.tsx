import { formatNaira, formatTime, type Withdrawal } from '@chakam/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { hasDemoTools } from '@/demo';
import { rejectPayout } from '@/queries';
import { color, font, space } from '@/theme';

const SLOW_MS = 5 * 60_000;

type StageState = 'done' | 'now' | 'later';

/** Screen 18 */
export function OnTheWayScreen({
  withdrawal,
  onLeave,
}: {
  withdrawal: Withdrawal;
  onLeave: () => void;
}) {
  const { bank, amountKobo, feeKobo, createdAt, sentAt, arrivedAt, id } = withdrawal;
  const total = formatNaira(amountKobo + feeKobo);
  const slow = useIsSlow(createdAt) && !arrivedAt;

  return (
    <Screen
      footer={
        <>
          <Button title="Done" onPress={onLeave} />
          {/* Before it is sent, the bank has nothing to reject. */}
          {hasDemoTools && sentAt && !arrivedAt && (
            <Button
              title="Demo: bank rejects it"
              variant="text"
              onPress={() => rejectPayout(id).catch(() => {})}
            />
          )}
        </>
      }
    >
      <BackButton onPress={onLeave} />
      <AppText style={styles.where} accessibilityLiveRegion="polite">
        {arrivedAt ? `Arrived in ${bank}` : `On the way to ${bank}`}
      </AppText>
      <View style={styles.amount}>
        <Amount kobo={amountKobo} />
      </View>
      <Card>
        <View style={styles.stages}>
          <Stage
            state="done"
            title="Taken from your balance"
            detail={`${formatTime(createdAt)}, ${total}`}
          />
          <Stage
            state={arrivedAt ? 'done' : 'now'}
            title={arrivedAt ? 'Sent to your bank' : 'Sending to your bank'}
            detail={
              slow
                ? 'Taking longer than usual. We keep checking.'
                : arrivedAt && sentAt
                  ? formatTime(sentAt)
                  : 'Most arrive in a few minutes'
            }
          />
          <Stage
            last
            state={arrivedAt ? 'done' : 'later'}
            title="Arrived"
            detail={arrivedAt ? formatTime(arrivedAt) : 'We’ll show it here and on Home'}
          />
        </View>
      </Card>
      {!arrivedAt && (
        <AppText tone="muted" style={styles.note}>
          You can close this screen. If your bank can’t take it, the full {total} comes back to your
          balance.
        </AppText>
      )}
    </Screen>
  );
}

type StageProps = { state: StageState; title: string; detail: string; last?: boolean };
const words = { done: 'Done', now: 'Happening now', later: 'Not yet' };

function Stage({ state, title, detail, last = false }: StageProps) {
  return (
    <View
      style={styles.stage}
      accessible
      accessibilityLabel={`${title}. ${words[state]}. ${detail}`}
    >
      <View style={styles.track}>
        <View style={[styles.circle, styles[state]]}>
          {state !== 'later' && (
            <Icon name={state === 'done' ? 'check' : 'clock'} size={20} tone="ground" weight={3} />
          )}
        </View>
        {!last && <View style={styles.line} />}
      </View>
      <View style={styles.words}>
        <AppText variant="label">{title}</AppText>
        <AppText variant="small" tone="muted">
          {detail}
        </AppText>
      </View>
    </View>
  );
}

function useIsSlow(createdAt: string) {
  const isSlow = () => Date.now() - Date.parse(createdAt) > SLOW_MS;
  const [slow, setSlow] = useState(isSlow);
  useEffect(() => {
    const timer = setInterval(() => setSlow(Date.now() - Date.parse(createdAt) > SLOW_MS), 20_000);
    return () => clearInterval(timer);
  }, [createdAt]);
  return slow;
}

const styles = StyleSheet.create({
  where: { fontFamily: font.medium, fontSize: 17, lineHeight: 24, marginTop: 22 },
  amount: { alignItems: 'flex-start', marginTop: 6, marginBottom: 28 },
  stages: { paddingTop: space.md },
  stage: { flexDirection: 'row', gap: 14 },
  track: { alignItems: 'center' },
  circle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  done: { backgroundColor: color.text },
  now: { backgroundColor: color.yellow },
  later: { backgroundColor: color.raised },
  line: { width: 3, flexGrow: 1, minHeight: 26, backgroundColor: color.raised },
  words: { flex: 1, paddingBottom: space.xl },
  note: { fontSize: 15, lineHeight: 21, marginTop: 18 },
});
