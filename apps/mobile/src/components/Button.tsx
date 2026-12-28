import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { color, radius, space } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Props = {
  title: string;
  /** Return a promise and the button shows loading until it settles. */
  onPress: () => void | Promise<unknown>;
  variant?: 'yellow' | 'grey' | 'black' | 'text';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** For a text button on a yellow, green or orange screen. */
  onBright?: boolean;
};

const backgrounds = {
  yellow: color.yellow,
  grey: color.raised,
  black: color.ground,
  text: 'transparent',
};

export function Button({
  title,
  onPress,
  variant = 'yellow',
  icon,
  loading = false,
  disabled = false,
  onBright = false,
}: Props) {
  const [pending, setPending] = useState(false);
  // State only changes on the next render. A ref changes at once, so a fast second tap is stopped.
  const locked = useRef(false);

  const busy = loading || pending;
  const blocked = busy || disabled;
  const tone = variant === 'yellow' || (variant === 'text' && onBright) ? 'ground' : 'text';

  async function press() {
    if (blocked || locked.current) return;
    const result = onPress();
    if (!(result instanceof Promise)) return;

    locked.current = true;
    setPending(true);
    const unlock = () => {
      locked.current = false;
      setPending(false);
    };
    // The caller handles its own errors. Here we only make the button usable again.
    await result.then(unlock, (error) => {
      unlock();
      throw error;
    });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: blocked, busy }}
      disabled={blocked}
      onPress={press}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: backgrounds[variant] },
        pressed && styles.pressed,
        disabled && !busy && styles.disabled,
      ]}
    >
      {busy ? <ActivityIndicator color={color[tone]} /> : icon && <Icon name={icon} tone={tone} />}
      <AppText variant="heading" tone={tone} accessibilityRole="none" style={styles.title}>
        {title}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
  },
  title: { flexShrink: 1, textAlign: 'center' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
});
