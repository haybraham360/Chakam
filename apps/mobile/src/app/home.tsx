import { Redirect, router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { messageFor } from '@/api';
import { signOut } from '@/auth/auth';
import { AccountCard } from '@/components/AccountCard';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { LoadingState } from '@/components/LoadingState';
import { Logo } from '@/components/Logo';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useShop } from '@/queries';
import { space } from '@/theme';

/** Sends new owners to shop setup. The rest is a stand-in until step 07 builds the real Home. */
export default function Home() {
  const { data: shop, error, refetch } = useShop();

  if (shop === null) return <Redirect href="/shop-details" />;

  return (
    <Screen footer={<Button title="Sign out" variant="grey" onPress={signOut} />}>
      <Logo />
      {shop ? (
        <View style={styles.middle}>
          <AppText variant="title">{shop.name}</AppText>
          {shop.account ? (
            <AccountCard
              accountNumber={shop.account.number}
              bank={shop.account.bank}
              shop={shop.name}
            />
          ) : (
            <AppText tone="muted">Creating your account number.</AppText>
          )}
          <Button
            title="My number"
            icon="share"
            variant="grey"
            onPress={() => router.push('/account-number')}
          />
        </View>
      ) : error ? (
        <View style={styles.middle}>
          <ErrorState message={messageFor(error)} onAction={refetch} />
        </View>
      ) : (
        <LoadingState message="Opening your shop" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flexGrow: 1, justifyContent: 'center', gap: space.lg },
});
