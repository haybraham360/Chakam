import { firstName } from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { signOut, useAuth } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ErrorText } from '@/components/ErrorText';
import { Screen } from '@/components/Screen';
import { SettingsRow, SettingsSwitch } from '@/components/Settings';
import {
  runEveningPayouts,
  setEveningPayout,
  useShop,
  useStaff,
  useWithdrawalSetup,
} from '@/queries';
import { avatar, color, space } from '@/theme';

function listNames(names: string[]) {
  if (names.length > 2) return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return names.join(' and ') || 'Invite someone to sell with you';
}

/** Screen 20 */
export default function Shop() {
  const { data: shop } = useShop();
  const { data: setup } = useWithdrawalSetup();
  const { data: people } = useStaff();
  const biometrics = useAuth().session?.biometrics;
  const [error, setError] = useState<string>();
  const bankAccount = setup?.bankAccount;

  async function attempt(work: () => Promise<unknown>) {
    setError(undefined);
    try {
      await work();
    } catch (problem) {
      setError(messageFor(problem));
    }
  }

  function changeEvening(on: boolean) {
    if (!on) return attempt(() => setEveningPayout({ on }));
    router.push(bankAccount ? '/evening-payout' : '/bank-account');
  }

  return (
    <Screen aboveTabs>
      <AppText variant="title" style={styles.title}>
        Shop
      </AppText>
      <View style={styles.cards}>
        <Card>
          <SettingsRow
            icon="shop"
            background={color.yellow}
            title={shop?.name ?? ''}
            detail="Shop details"
            onPress={() => router.push('/shop-info')}
          />
          <SettingsRow
            icon="person"
            background={avatar[2]}
            title="Staff"
            detail={
              people && listNames(people.staff.map(({ name, phone }) => firstName(name ?? phone)))
            }
            onPress={() => router.push('/staff')}
          />
          <SettingsRow
            icon="bank"
            background={avatar[1]}
            title="Bank for withdrawals"
            detail={
              setup &&
              (bankAccount
                ? `${bankAccount.bank}, ending ${bankAccount.last4}`
                : 'Add your bank account')
            }
            onPress={() => router.push('/bank-account')}
          />
        </Card>
        <Card>
          <SettingsSwitch
            title="Send my money every evening"
            detail={bankAccount ? `8:00 PM, to ${bankAccount.bank}` : '8:00 PM, to your bank'}
            value={setup?.eveningPayout ?? false}
            disabled={!setup}
            onChange={changeEvening}
          />
        </Card>
        {error && <ErrorText>{error}</ErrorText>}
        {__DEV__ && setup?.eveningPayout && (
          <Button
            title="Demo: it’s 8 PM now"
            variant="grey"
            onPress={() => attempt(runEveningPayouts)}
          />
        )}
        <Card>
          <SettingsRow
            icon="face"
            title="PIN and fingerprint"
            detail={biometrics ? 'On' : 'PIN only'}
            onPress={() => router.push('/security')}
          />
          <SettingsRow
            icon="list"
            title="Activity"
            detail="Who did what, and when"
            onPress={() => router.push('/activity')}
          />
          <SettingsRow
            icon="share"
            title="Account number poster"
            detail="Share or print"
            onPress={() => router.push('/account-number')}
          />
        </Card>
        <Button title="Sign out" variant="text" onPress={signOut} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, marginBottom: space.lg },
  cards: { gap: space.md },
});
