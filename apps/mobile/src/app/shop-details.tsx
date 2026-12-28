import { createShopSchema } from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError, messageFor } from '@/api';
import { signOut } from '@/auth/auth';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { ErrorText } from '@/components/ErrorText';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { createShop } from '@/queries';
import { color, space } from '@/theme';

type Errors = { shopName?: string; ownerName?: string; bvn?: string; form?: string };

/** Says which field a refusal from the server is about. */
const fieldFor: Record<string, keyof Errors> = { name_mismatch: 'ownerName', unknown_bvn: 'bvn' };

/** Screen 04 */
export default function ShopDetails() {
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  // Filled in for them, so nobody is ever asked for a real one.
  const [bvn, setBvn] = useState('222 0000 0001');
  const [errors, setErrors] = useState<Errors>({});

  async function submit() {
    const { shape } = createShopSchema;
    const problems: Errors = {
      shopName: shape.shopName.safeParse(shopName).success
        ? undefined
        : 'Enter a shop name, up to 40 letters.',
      ownerName: shape.ownerName.safeParse(ownerName).success ? undefined : 'Enter your full name.',
      bvn: shape.bvn.safeParse(bvn).success ? undefined : 'A BVN has 11 digits.',
    };
    setErrors(problems);
    if (Object.values(problems).some(Boolean)) return;

    try {
      await createShop({ shopName, ownerName, bvn });
      router.replace('/account-number');
    } catch (error) {
      const field = (error instanceof ApiError && fieldFor[error.code]) || 'form';
      setErrors({ [field]: messageFor(error) });
    }
  }

  return (
    <Screen
      footer={
        <>
          {errors.form && <ErrorText>{errors.form}</ErrorText>}
          <Button title="Create my account number" onPress={submit} />
          <Button title="Sign out" variant="text" onPress={signOut} />
        </>
      }
    >
      <AppText variant="title" style={styles.title}>
        Tell us about your shop
      </AppText>
      <View style={styles.fields}>
        <TextField
          label="Shop name"
          value={shopName}
          onChangeText={setShopName}
          error={errors.shopName}
          placeholder="Mama Chidi Provisions"
          autoCapitalize="words"
          maxLength={40}
        />
        <TextField
          label="Owner’s full name"
          value={ownerName}
          onChangeText={setOwnerName}
          error={errors.ownerName}
          placeholder="Chidinma Okafor"
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          maxLength={80}
        />
        <TextField
          label="BVN"
          value={bvn}
          onChangeText={setBvn}
          error={errors.bvn}
          keyboardType="number-pad"
          maxLength={14}
        />
        <View style={styles.notice}>
          <View style={styles.badge}>
            <Icon name="alert" tone="ground" weight={3} />
          </View>
          <AppText style={styles.noticeText}>
            This is a demo. Use the test BVN shown here, never your real one.
          </AppText>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: space.xxl, marginBottom: space.xxl },
  fields: { gap: space.md },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xs,
    paddingVertical: space.sm,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.yellow,
  },
  noticeText: { flex: 1, fontSize: 15, lineHeight: 21 },
});
