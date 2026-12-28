import { Pressable, StyleSheet } from 'react-native';

import { color } from '@/theme';

import { Icon } from './Icon';

type Props = {
  onPress: () => void;
  /** For a yellow, green or orange screen. */
  onBright?: boolean;
};

export function BackButton({ onPress, onBright = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={onPress}
      style={({ pressed }) => [styles.back, onBright && styles.onBright, pressed && styles.pressed]}
    >
      <Icon name="back" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
  },
  onBright: { backgroundColor: color.ground },
  pressed: { opacity: 0.75 },
});
