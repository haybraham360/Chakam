import { Pressable, StyleSheet, View } from 'react-native';

import { color, font, space } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Props = {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** See-through, for the berry glow on Home. */
  onGlow?: boolean;
  disabled?: boolean;
};

export function RoundAction({ icon, label, onPress, onGlow = false, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View style={[styles.circle, onGlow && styles.glow]}>
        <Icon name={icon} size={24} />
      </View>
      <AppText variant="small" style={styles.label}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: { flex: 1, alignItems: 'center', gap: space.sm },
  circle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.raised,
  },
  glow: { backgroundColor: 'rgba(11,12,16,0.42)' },
  label: { fontFamily: font.medium, textAlign: 'center' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
});
