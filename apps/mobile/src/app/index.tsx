import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Logo } from '@/components/Logo';
import { Screen } from '@/components/Screen';
import { color, font, space } from '@/theme';

const openPhone = () => router.push('/phone');
// In development, press and hold the logo to open the component kit.
const openKit = __DEV__ ? () => router.push('/kit') : undefined;

/** Screen 01 */
export default function Welcome() {
  return (
    <Screen
      background="glow"
      footer={
        <>
          <Button title="Set up my shop" onPress={openPhone} />
          <Button title="I already have an account" variant="text" onPress={openPhone} />
        </>
      }
    >
      <Pressable
        accessibilityRole="image"
        accessibilityLabel="Chakam"
        onLongPress={openKit}
        style={styles.logo}
      >
        <Logo />
      </Pressable>

      <View style={styles.example}>
        <View style={styles.landed}>
          <View style={styles.landedTitle}>
            <Icon name="check" size={20} tone="ground" weight={3} />
            <AppText variant="label" tone="ground" style={styles.flex}>
              Money has landed
            </AppText>
          </View>
          <Amount kobo={500000} tone="ground" />
          <AppText tone="ground" style={styles.sender}>
            Tunde Bakare, from OPay
          </AppText>
        </View>
        <View style={styles.staff}>
          <Avatar name="Blessing Eze" />
          <AppText style={[styles.flex, styles.note]}>
            Blessing at the counter saw it too. No need to call you.
          </AppText>
        </View>
      </View>

      <AppText variant="title" style={styles.title}>
        Know when the money has really landed
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  logo: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  example: { flexGrow: 1, justifyContent: 'center', gap: 10, paddingVertical: space.xxl },
  landed: {
    gap: space.md,
    padding: 22,
    borderRadius: 28,
    backgroundColor: color.landed,
    transform: [{ rotate: '-3deg' }],
  },
  landedTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  sender: { fontFamily: font.medium, fontSize: 15 },
  staff: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginLeft: 28,
    paddingHorizontal: 18,
    paddingVertical: space.lg,
    borderRadius: 28,
    backgroundColor: color.ground,
    transform: [{ rotate: '2deg' }],
  },
  note: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 33, lineHeight: 38, letterSpacing: -1.2 },
});
