import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { color } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Look = { title: string; detail?: string; icon?: IconName; background?: string };

function Words({ title, detail, icon, background = color.raised }: Look) {
  return (
    <>
      {icon && (
        <View style={[styles.circle, { backgroundColor: background }]}>
          <Icon name={icon} tone={background === color.raised ? 'text' : 'ground'} />
        </View>
      )}
      <View style={styles.words}>
        <AppText variant="label">{title}</AppText>
        {detail && (
          <AppText variant="small" tone="muted">
            {detail}
          </AppText>
        )}
      </View>
    </>
  );
}

/** Opens another page. */
export function SettingsRow({ onPress, ...look }: Look & { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={look.detail ? `${look.title}. ${look.detail}` : look.title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Words {...look} />
      <Icon name="forward" size={18} tone="muted" />
    </Pressable>
  );
}

type SwitchProps = Look & {
  value: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void | Promise<void>;
};

/** Shows what is saved, so it only moves once the change has really happened. */
export function SettingsSwitch({ value, disabled = false, onChange, ...look }: SwitchProps) {
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.row}>
      <Words {...look} />
      <Switch
        accessibilityLabel={look.detail ? `${look.title}. ${look.detail}` : look.title}
        value={value}
        disabled={disabled || busy}
        onValueChange={async (next) => {
          setBusy(true);
          try {
            await onChange(next);
          } finally {
            setBusy(false);
          }
        }}
        trackColor={{ false: color.border, true: color.yellow }}
        thumbColor={value ? color.ground : color.text}
        ios_backgroundColor={color.border}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 9,
  },
  circle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: { flex: 1 },
  pressed: { opacity: 0.75 },
});
