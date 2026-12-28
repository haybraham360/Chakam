import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { AppText } from './AppText';
import { ErrorText } from './ErrorText';

type Props = Omit<TextInputProps, 'style' | 'onFocus' | 'onBlur'> & {
  label: string;
  error?: string;
};

export function TextField({ label, error, editable = true, ...props }: Props) {
  const [focused, setFocused] = useState(false);
  const borderColor = error ? color.warn : focused ? color.text : color.border;

  return (
    <View style={styles.field}>
      <View style={[styles.box, { borderColor }, !editable && styles.disabled]}>
        <AppText variant="small" tone="muted">
          {label}
        </AppText>
        <TextInput
          accessibilityLabel={error ? `${label}. ${error}` : label}
          placeholderTextColor={color.border}
          selectionColor={color.yellow}
          editable={editable}
          {...props}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.input}
        />
      </View>
      {error && <ErrorText>{error}</ErrorText>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.sm },
  box: {
    backgroundColor: color.card,
    borderWidth: 1.5,
    borderRadius: radius.input,
    paddingHorizontal: 18,
    paddingVertical: space.md,
  },
  input: {
    minHeight: 32,
    padding: 0,
    color: color.text,
    fontFamily: font.semibold,
    fontSize: 18,
  },
  disabled: { opacity: 0.5 },
});
