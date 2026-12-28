import { StyleSheet, View } from 'react-native';

import { font } from '@/theme';

import { AppText } from './AppText';

export function TestMoney() {
  return (
    <View style={styles.pill}>
      <AppText variant="small" style={styles.text}>
        Test money
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(11,12,16,0.42)',
  },
  text: { fontFamily: font.semibold, fontSize: 13, lineHeight: 18 },
});
