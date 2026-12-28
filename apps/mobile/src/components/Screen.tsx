import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, space } from '@/theme';

import { GlowBackground } from './GlowBackground';

type Props = {
  children: ReactNode;
  background?: 'ground' | 'yellow' | 'landed' | 'glow';
  /** Stays fixed at the bottom while the rest scrolls. */
  footer?: ReactNode;
};

export function Screen({ children, background = 'ground', footer }: Props) {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, space.lg) + space.sm;

  return (
    <KeyboardAvoidingView
      // Lifts the bottom button above the keyboard.
      behavior="padding"
      style={[
        styles.fill,
        { backgroundColor: background === 'glow' ? color.ground : color[background] },
      ]}
    >
      {background === 'glow' && <GlowBackground />}
      {/* It scrolls, so nothing is lost on a small phone or with large text. */}
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + space.md, paddingBottom: footer ? space.lg : bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {children}
      </ScrollView>
      {footer && <View style={[styles.footer, { paddingBottom: bottom }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space.xl },
  footer: { paddingHorizontal: space.xl, paddingTop: space.sm },
});
