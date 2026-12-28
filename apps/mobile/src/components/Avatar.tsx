import { StyleSheet, View } from 'react-native';

import { avatar, font } from '@/theme';

import { AppText } from './AppText';

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toUpperCase();
}

/** The same name always gives the same colour, on every phone. */
export function colorFor(name: string) {
  let hash = 0;
  for (const letter of name.trim().toLowerCase()) {
    hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 1_000_003;
  }
  return avatar[hash % avatar.length];
}

/** Decoration. The name is always written next to it, so screen readers skip this. */
export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(name) },
      ]}
    >
      <AppText
        tone="ground"
        allowFontScaling={false}
        style={{ fontFamily: font.bold, fontSize: size * 0.34, lineHeight: size * 0.46 }}
      >
        {initials(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
});
