import type { ReactNode } from 'react';
import { Linking, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { color, font, space } from '@/theme';

const PHONE = { width: 402, height: 844 };
const apk = process.env.EXPO_PUBLIC_APK_URL;

/** On a computer, the app keeps the shape of a phone, beside a few words about what this is. */
export function WebFrame({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const big = width >= 600;
  return (
    // The same boxes at every size, so making the window smaller never restarts the app.
    <View style={[styles.page, big && styles.centred]}>
      {width >= 960 && (
        <View style={styles.about}>
          <AppText style={styles.title}>Has the money really landed?</AppText>
          <AppText style={styles.text}>
            Chakam tells the person at a shop’s counter when a customer’s bank transfer has arrived.
            They never have to call the owner, or trust a screenshot.
          </AppText>
          <AppText style={styles.text}>
            Open this page in two tabs. Be the staff in one and the shop owner in the other, then
            watch both change when a customer pays.
          </AppText>
          <AppText style={styles.small}>This is a demo. All the money is pretend.</AppText>
          {apk && (
            <Button
              title="Download for Android"
              variant="grey"
              onPress={() => Linking.openURL(apk)}
            />
          )}
        </View>
      )}
      <View
        style={
          big
            ? [styles.phone, { height: Math.min(PHONE.height, height - 2 * space.xxl) }]
            : styles.fill
        }
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  centred: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 72,
    backgroundColor: '#050608',
  },
  fill: { flex: 1 },
  phone: {
    width: PHONE.width,
    overflow: 'hidden',
    borderRadius: 44,
    borderWidth: 1,
    borderColor: color.raised,
  },
  about: { width: 380, gap: space.xl },
  title: { fontFamily: font.display, fontSize: 34, lineHeight: 44 },
  text: { fontSize: 17, lineHeight: 26, color: color.muted },
  small: { fontSize: 14, color: color.yellow },
});
