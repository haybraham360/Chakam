import { StyleSheet, View } from 'react-native';

import { space } from '@/theme';

import { AppText } from './AppText';
import { Icon } from './Icon';

export function ErrorText({ children }: { children: string }) {
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <Icon name="alert" size={18} tone="warn" weight={2.8} />
      <AppText variant="small" tone="warn" style={styles.text}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingHorizontal: space.sm },
  text: { flexShrink: 1 },
});
