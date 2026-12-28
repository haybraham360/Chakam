import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/BackButton';
import { ComingSoon } from '@/components/ComingSoon';
import { Screen } from '@/components/Screen';
import { space } from '@/theme';

/** Withdraw (step 09) and Today's report (step 10) open this until they are built. */
export default function Soon() {
  const { title } = useLocalSearchParams<{ title: string }>();
  return (
    <Screen>
      <BackButton onPress={() => router.back()} />
      <View style={styles.body}>
        <ComingSoon title={title} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ body: { marginTop: space.lg } });
