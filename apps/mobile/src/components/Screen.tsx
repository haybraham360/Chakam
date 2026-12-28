import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, space } from '@/theme';

import { useTabBarSpace } from './FloatingTabBar';
import { GlowBackground } from './GlowBackground';

type Props = {
  children: ReactNode;
  background?: 'ground' | 'yellow' | 'landed' | 'glow';
  /** Stays fixed at the top while the rest scrolls. */
  header?: ReactNode;
  /** Stays fixed at the bottom while the rest scrolls. */
  footer?: ReactNode;
  /** For a screen inside the tabs, whose tab bar floats on top of it. */
  aboveTabs?: boolean;
};

export function Screen({
  children,
  background = 'ground',
  header,
  footer,
  aboveTabs = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const top = insets.top + space.md;
  const tabBarSpace = useTabBarSpace();
  const bottom = aboveTabs ? tabBarSpace : Math.max(insets.bottom, space.lg) + space.sm;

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
      {header && <View style={[styles.header, { paddingTop: top }]}>{header}</View>}
      {/* It scrolls, so nothing is lost on a small phone or with large text. */}
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.content,
          { paddingTop: header ? 0 : top, paddingBottom: footer ? space.lg : bottom },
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
  header: { paddingHorizontal: space.xl, paddingBottom: space.md },
  footer: { paddingHorizontal: space.xl, paddingTop: space.sm },
});
