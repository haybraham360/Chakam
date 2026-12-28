import { Pressable, StyleSheet, View } from 'react-native';

import { color, font } from '@/theme';

import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export type Tab<Key extends string> = { key: Key; label: string; icon: IconName };

export type TabBarProps<Key extends string> = {
  tabs: readonly Tab<Key>[];
  current: string;
  onChange: (key: Key) => void;
};

export function TabBar<Key extends string>({ tabs, current, onChange }: TabBarProps<Key>) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const selected = tab.key === current;
        const tone = selected ? 'ground' : 'text';
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(tab.key)}
            style={[styles.tab, selected && styles.selected]}
          >
            <Icon name={tab.icon} size={21} tone={tone} />
            {/* Four labels share one row, so they stop growing at 130%. */}
            <AppText
              variant="small"
              tone={tone}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={styles.label}
            >
              {tab.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    gap: 4,
    padding: 6,
    borderRadius: 33,
    backgroundColor: color.raised,
  },
  tab: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 27,
  },
  selected: { backgroundColor: color.text },
  label: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16 },
});
