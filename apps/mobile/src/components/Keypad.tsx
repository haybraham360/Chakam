import { DEMO_PIN } from '@chakam/shared';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { isPublicDemo } from '@/demo';
import { usePrivateScreen } from '@/privacy';
import { color, font } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

type Props = {
  /** Gets '0' to '9', or '00'. */
  onDigits: (digits: string) => void;
  onDelete: () => void;
  /** Bottom left key: '00' for amounts, a function for face or fingerprint, or empty. */
  corner?: '00' | (() => void);
};

function Key({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.key, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

export function Keypad({ onDigits, onDelete, corner }: Props) {
  const digit = (value: string) => (
    <Key key={value} label={value} onPress={() => onDigits(value)}>
      <AppText maxFontSizeMultiplier={1.3} style={styles.digit}>
        {value}
      </AppText>
    </Key>
  );

  return (
    <View style={styles.pad}>
      <View style={styles.row}>{['1', '2', '3'].map(digit)}</View>
      <View style={styles.row}>{['4', '5', '6'].map(digit)}</View>
      <View style={styles.row}>{['7', '8', '9'].map(digit)}</View>
      <View style={styles.row}>
        {corner === '00' && digit('00')}
        {typeof corner === 'function' && (
          <Key label="Use face or fingerprint" onPress={corner}>
            <Icon name="face" size={26} />
          </Key>
        )}
        {!corner && <View style={styles.key} />}
        {digit('0')}
        <Key label="Delete" onPress={onDelete}>
          <Icon name="delete" size={26} />
        </Key>
      </View>
    </View>
  );
}

type PinDotsProps = { filled: number; length?: number };

export function PinDots({ filled, length = 4 }: PinDotsProps) {
  // Every screen that asks for a PIN shows these, so none can forget.
  usePrivateScreen();
  return (
    <View style={styles.pin}>
      <View
        style={styles.dots}
        accessible
        accessibilityLabel={`PIN, ${filled} of ${length} digits entered`}
      >
        {Array.from({ length }, (_, index) => (
          <View key={index} style={[styles.dot, index < filled && styles.dotFilled]} />
        ))}
      </View>
      {isPublicDemo && <AppText style={styles.demo}>The demo PIN is {DEMO_PIN}</AppText>}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: 4 },
  row: { flexDirection: 'row', gap: 4 },
  key: {
    flex: 1,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
  },
  pressed: { backgroundColor: color.raised },
  digit: { fontFamily: font.semibold, fontSize: 25, lineHeight: 32 },
  pin: { gap: 18 },
  demo: { textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: color.border },
  dotFilled: { borderColor: color.yellow, backgroundColor: color.yellow },
});
