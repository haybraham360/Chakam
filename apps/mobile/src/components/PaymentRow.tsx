import { formatNaira, speakNaira, type Kobo } from '@chakam/shared';
import { Pressable, StyleSheet, View } from 'react-native';

import { font, space } from '@/theme';

import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { StatusLabel, statuses, type PaymentStatus } from './StatusLabel';

type Props = {
  name: string;
  time: string;
  bank: string;
  kobo: Kobo;
  status: PaymentStatus;
  onPress: () => void;
};

export function PaymentRow({ name, time, bank, kobo, status, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${speakNaira(kobo)}, ${statuses[status].word}, ${time}, ${bank}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar name={name} />
      <View style={styles.person}>
        <AppText variant="label">{name}</AppText>
        <AppText variant="small" tone="muted">
          {time}, {bank}
        </AppText>
      </View>
      <View style={styles.money}>
        <AppText style={styles.amount}>{formatNaira(kobo)}</AppText>
        <StatusLabel status={status} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  person: { flex: 1 },
  money: { alignItems: 'flex-end' },
  amount: { fontFamily: font.bold },
  pressed: { opacity: 0.75 },
});
