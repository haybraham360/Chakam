import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

type Props = { accountNumber: string; bank: string; shop: string };

export function AccountCard({ accountNumber, bank, shop }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    await Clipboard.setStringAsync(accountNumber);
    setCopied(true);
    AccessibilityInfo.announceForAccessibility('Account number copied');
  }

  // 9012345678 is easier to read out as 9012 345 678.
  const grouped = accountNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3');

  return (
    <View style={styles.card}>
      <View
        style={styles.details}
        accessible
        accessibilityLabel={`Customers pay to ${accountNumber.split('').join(' ')}, ${bank}, ${shop}`}
      >
        <AppText variant="small" tone="ground" style={styles.caption}>
          {copied ? 'Copied' : 'Customers pay to'}
        </AppText>
        <AppText
          variant="title"
          tone="ground"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.number}
        >
          {grouped}
        </AppText>
        <AppText variant="small" tone="ground">
          {bank}, {shop}
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Copy account number"
        onPress={copy}
        style={({ pressed }) => [styles.copy, pressed && styles.pressed]}
      >
        <Icon name={copied ? 'check' : 'copy'} size={21} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: 18,
    paddingVertical: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.yellow,
  },
  details: { flex: 1, gap: 4 },
  caption: { fontFamily: font.medium },
  number: { fontSize: 21, lineHeight: 26, letterSpacing: -0.7 },
  copy: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ground,
  },
  pressed: { opacity: 0.75 },
});
