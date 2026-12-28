import { StyleSheet, View } from 'react-native';

import { signOut, useAuth } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Logo } from '@/components/Logo';
import { Screen } from '@/components/Screen';

/** A stand-in. Step 05 sends new owners to shop setup, and step 07 builds the real Home. */
export default function Home() {
  const { session } = useAuth();
  return (
    <Screen footer={<Button title="Sign out" variant="grey" onPress={signOut} />}>
      <Logo />
      <View style={styles.middle}>
        <AppText variant="title">You’re signed in</AppText>
        <AppText tone="muted">{session?.phone.replace('+234', '0')}</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flexGrow: 1, justifyContent: 'center', gap: 10 },
});
