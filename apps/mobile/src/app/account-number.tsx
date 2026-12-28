import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { AppText } from '@/components/AppText';
import { Button } from '@/components/Button';
import { LoadingState } from '@/components/LoadingState';
import { Poster, type PosterView } from '@/components/Poster';
import { Screen } from '@/components/Screen';
import { useShop } from '@/queries';
import { space } from '@/theme';

const goHome = () => router.replace('/home');

/** Screen 05 */
export default function AccountNumber() {
  const { data: shop } = useShop();
  const poster = useRef<PosterView>(null);
  const [failed, setFailed] = useState(false);

  async function share() {
    setFailed(false);
    try {
      const picture = await captureRef(poster, { format: 'png', result: 'tmpfile' });
      await Sharing.shareAsync(picture, { mimeType: 'image/png', dialogTitle: 'Share or print' });
    } catch {
      setFailed(true);
    }
  }

  if (!shop?.account) {
    return (
      <Screen
        background="yellow"
        footer={<Button title="Go to my shop" variant="text" onBright onPress={goHome} />}
      >
        <StatusBar style="dark" />
        <LoadingState
          tone="ground"
          message="Creating your account number. You can leave this open."
        />
      </Screen>
    );
  }

  return (
    <Screen
      background="yellow"
      footer={
        <>
          {failed && (
            <AppText tone="ground" style={styles.failed} accessibilityLiveRegion="polite">
              We couldn’t make the picture. Try again.
            </AppText>
          )}
          <Button title="Share or print" variant="black" icon="share" onPress={share} />
          <Button title="Go to my shop" variant="text" onBright onPress={goHome} />
        </>
      }
    >
      <StatusBar style="dark" />
      <AppText variant="title" tone="ground" style={styles.title}>
        Stick this on your wall
      </AppText>
      <View style={styles.middle}>
        <Poster
          ref={poster}
          shop={shop.name}
          accountNumber={shop.account.number}
          bank={shop.account.bank}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: space.lg },
  // The poster has its own yellow edge, so it cancels the screen's.
  middle: { flexGrow: 1, justifyContent: 'center', marginHorizontal: -space.xl },
  failed: { textAlign: 'center' },
});
