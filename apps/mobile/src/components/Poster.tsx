import { groupAccountNumber } from '@chakam/shared';
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { color, font, radius, space } from '@/theme';

import { AppText } from './AppText';
import { Logo } from './Logo';

export type PosterView = ComponentRef<typeof View>;

type Props = { ref: Ref<PosterView>; shop: string; accountNumber: string; bank: string };

/** What the owner prints or shares. Everything inside `ref` ends up in the picture. */
export function Poster({ ref, shop, accountNumber, bank }: Props) {
  return (
    // The yellow edge is part of the picture. Without it, the round corners turn black in WhatsApp.
    // collapsable={false} stops Android removing this view, which would leave nothing to capture.
    <View ref={ref} collapsable={false} style={styles.picture}>
      <View style={styles.panel}>
        <AppText variant="title" tone="yellow" style={styles.center}>
          {shop}
        </AppText>
        <AppText style={styles.center}>Pay by transfer to</AppText>
        <AppText
          variant="title"
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={accountNumber.split('').join(' ')}
          style={styles.number}
        >
          {groupAccountNumber(accountNumber)}
        </AppText>
        <AppText style={styles.bank}>{bank}</AppText>
        <Logo height={26} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  picture: { padding: space.xl, backgroundColor: color.yellow },
  panel: {
    alignItems: 'center',
    gap: 18,
    paddingHorizontal: space.xl,
    paddingVertical: 36,
    borderRadius: radius.panel,
    backgroundColor: color.ground,
  },
  center: { textAlign: 'center' },
  number: { fontSize: 33, lineHeight: 40, letterSpacing: -1.2 },
  bank: { fontFamily: font.semibold, fontSize: 19, lineHeight: 26 },
});
