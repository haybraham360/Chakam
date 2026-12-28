import { formatNaira, formatTime, type Withdrawal } from '@chakam/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { Card, DetailRow } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { useBalance } from '@/queries';
import { color, space } from '@/theme';

/** This one has ended, so trying again starts a new withdrawal, with a new key. */
function startAgain() {
  router.dismissAll();
  router.push('/withdraw');
}

/** Screen 19. Where the money is comes first, then why, then what to do. */
export function ReturnedScreen({
  withdrawal,
  onLeave,
}: {
  withdrawal: Withdrawal;
  onLeave: () => void;
}) {
  const { amountKobo, feeKobo, status, returnedAt, reason } = withdrawal;
  const { data: balance } = useBalance();
  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <Button title="Try again" onPress={startAgain} />
          <Button
            title="Use another bank account"
            variant="grey"
            onPress={() => {
              startAgain();
              router.push('/bank-account');
            }}
          />
        </View>
      }
    >
      <BackButton onPress={onLeave} />
      <View style={styles.top} accessibilityLiveRegion="polite">
        <View style={styles.circle}>
          <Icon name="alert" size={48} tone="ground" weight={2.8} />
        </View>
        <AppText variant="title">
          {status === 'failed' ? 'Your bank didn’t accept it' : 'Your bank sent it back'}
        </AppText>
        <AppText style={styles.where}>
          Your {formatNaira(amountKobo + feeKobo)} is back in your balance
          {feeKobo > 0 && ', including the fee'}.
        </AppText>
      </View>
      <Card>
        {balance && <DetailRow label="Balance now" value={formatNaira(balance.availableKobo)} />}
        {returnedAt && <DetailRow label="Returned" value={formatTime(returnedAt)} />}
        {reason && <DetailRow label="Reason" value={reason} />}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { gap: 14, marginTop: 22, marginBottom: space.xxl },
  circle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.warn,
  },
  where: { fontSize: 17, lineHeight: 24 },
  footer: { gap: 10 },
});
