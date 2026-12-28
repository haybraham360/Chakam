import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { setBiometrics, useAuth } from '@/auth/auth';
import { askForBiometrics, canUseBiometrics } from '@/auth/biometrics';
import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Card } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { SettingsRow, SettingsSwitch } from '@/components/Settings';
import { space } from '@/theme';

/** Not in the designs. "PIN and fingerprint" on screen 20 opens it. */
export default function Security() {
  const on = useAuth().session?.biometrics ?? false;
  const [possible, setPossible] = useState<boolean>();
  useEffect(() => {
    canUseBiometrics().then(setPossible, () => setPossible(false));
  }, []);

  return (
    <Screen>
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        PIN and fingerprint
      </AppText>
      <View style={styles.body}>
        <Card>
          <SettingsRow
            title="Change your PIN"
            detail="You need the one you have now"
            onPress={() => router.push('/change-pin')}
          />
          <SettingsSwitch
            title="Unlock with fingerprint or face"
            detail={possible === false ? 'Not available on this phone' : 'Only on this phone'}
            value={on}
            disabled={!on && !possible}
            onChange={async (next) => {
              if (next && !(await askForBiometrics('Turn on fingerprint or face'))) return;
              await setBiometrics(next);
            }}
          />
        </Card>
        <AppText tone="muted">Withdrawals always need your PIN.</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 18, marginBottom: space.xl },
  body: { gap: space.lg },
});
