import { formatNaira, formatTime, speakNaira, type Sale } from '@chakam/shared';
import { useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { Amount } from '@/components/Amount';
import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { color, font } from '@/theme';

const chime = require('../../assets/sounds/paid.wav') as number;

type Props = {
  sale: Sale;
  /** It turned paid while someone was watching, so tell them. Not when opening an old sale. */
  celebrate: boolean;
  onLeave: () => void;
};

/** Screen 13. Only shown when the API says this sale is paid. */
export function PaidScreen({ sale, celebrate, onLeave }: Props) {
  const player = useAudioPlayer(chime);
  const [payment, ...others] = sale.payments;
  const extra = sale.receivedKobo - sale.amountKobo;
  const from = payment && `From ${payment.senderName}, ${payment.senderBank}`;

  useEffect(() => {
    if (!celebrate) return;
    player.play();
    // Some phones have no motor. The sound and the screen are enough.
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility(
      `Paid. ${speakNaira(sale.amountKobo)}. ${from}. You can hand over the goods.`,
    );
    // Once, when the screen opens. Later refreshes must not play it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen
      background="landed"
      footer={
        <>
          <Button title="Next sale" variant="black" onPress={onLeave} />
          {payment && (
            <Button
              title="Share receipt"
              variant="text"
              onBright
              onPress={() => router.push({ pathname: '/payment/[id]', params: { id: payment.id } })}
            />
          )}
        </>
      }
    >
      <StatusBar style="dark" />
      <View style={styles.middle}>
        <View style={styles.circle}>
          <Icon name="check" size={76} tone="landed" weight={3.4} />
        </View>
        <AppText variant="hero" tone="ground" accessibilityRole="header" style={styles.paid}>
          Paid
        </AppText>
        <Amount kobo={sale.amountKobo} tone="ground" />
        <View>
          {payment && (
            <AppText tone="ground" style={styles.details}>
              {from}
              {others.length > 0 && `, and ${others.length} more`}
            </AppText>
          )}
          <AppText tone="ground" style={styles.details}>
            Sale #{sale.number}
            {payment && `, ${formatTime(payment.landedAt)}`}
          </AppText>
        </View>
        {extra > 0 && (
          <AppText tone="ground" style={styles.goods}>
            {formatNaira(extra)} extra received
          </AppText>
        )}
        <AppText tone="ground" style={styles.goods}>
          You can hand over the goods.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  circle: {
    width: 132,
    height: 132,
    borderRadius: 66,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ground,
  },
  paid: { fontSize: 64, lineHeight: 72 },
  details: { textAlign: 'center', fontFamily: font.medium, fontSize: 18, lineHeight: 25 },
  goods: { textAlign: 'center', fontFamily: font.bold, fontSize: 19, lineHeight: 27 },
});
