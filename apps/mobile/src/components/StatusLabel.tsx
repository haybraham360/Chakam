import { StyleSheet, View } from 'react-native';

import { font } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

// Always an icon and a word, so the meaning never depends on colour alone.
export const statuses = {
  paid: { word: 'Paid', icon: 'check', tone: 'landed' },
  part_paid: { word: 'Part paid', icon: 'alert', tone: 'warn' },
  not_matched: { word: 'Not matched', icon: 'clock', tone: 'text' },
} as const;

export type PaymentStatus = keyof typeof statuses;

export function StatusLabel({ status }: { status: PaymentStatus }) {
  const { word, icon, tone } = statuses[status];
  return (
    <View style={styles.row}>
      <Icon name={icon} size={14} tone={tone} weight={2.8} />
      <AppText variant="small" tone={tone} style={styles.word}>
        {word}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  word: { fontFamily: font.medium },
});
