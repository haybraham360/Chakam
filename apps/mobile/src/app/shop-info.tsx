import { groupAccountNumber } from '@chakam/shared';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackButton } from '@/components/BackButton';
import { Card, DetailRow } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { useShop } from '@/queries';
import { space } from '@/theme';

/** Not in the designs. "Shop details" on screen 20 opens it. */
export default function ShopInfo() {
  const { data: shop } = useShop();
  return (
    <Screen>
      <BackButton onPress={() => router.back()} />
      <AppText variant="title" style={styles.title}>
        Shop details
      </AppText>
      <Card>
        <DetailRow label="Shop name" value={shop?.name ?? ''} />
        {shop?.account && (
          <>
            <DetailRow label="Account number" value={groupAccountNumber(shop.account.number)} />
            <DetailRow label="Bank" value={shop.account.bank} />
          </>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({ title: { marginTop: 18, marginBottom: space.xl } });
