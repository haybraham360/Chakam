import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { color, space } from '@/theme';

import { AppText } from './AppText';

type Props = { message: string; tone?: 'text' | 'ground' };

export function LoadingState({ message, tone = 'text' }: Props) {
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={color[tone]} />
      <AppText tone={tone} style={styles.message}>
        {message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  state: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  message: { textAlign: 'center' },
});
