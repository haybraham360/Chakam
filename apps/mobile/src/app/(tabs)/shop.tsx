import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { signOut } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { useShop } from '@/queries';
import { space } from '@/theme';

/** A stand-in until step 10 builds shop settings. */
export default function Shop() {
  const { data: shop } = useShop();
  return (
    <Screen aboveTabs>
      <AppText variant="title">{shop?.name}</AppText>
      <View style={styles.buttons}>
        <Button
          title="My number"
          icon="share"
          variant="grey"
          onPress={() => router.push('/account-number')}
        />
        <Button title="Sign out" variant="grey" onPress={signOut} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ buttons: { gap: space.md, marginTop: space.xxl } });
