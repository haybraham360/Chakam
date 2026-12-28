import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { AppText } from './AppText';

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <AppText tone="muted" style={styles.text}>
        {label}
      </AppText>
      <AppText style={[styles.text, styles.value]}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingVertical: 11,
  },
  text: { flexShrink: 1, fontSize: 15, lineHeight: 21 },
  value: { fontFamily: font.semibold, textAlign: 'right' },
});
