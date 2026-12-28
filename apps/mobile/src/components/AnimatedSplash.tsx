import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeOut,
  useReducedMotion,
  type CSSAnimationProperties,
} from 'react-native-reanimated';

import { color } from '@/theme';

import { LogoName, LogoRing, markGrid } from './Logo';

/**
 * Must match the still splash in app.json. splash-icon.png is 1024 wide and its mark is 634.6 wide,
 * so imageWidth 245 also draws the mark 152 wide.
 */
const MARK = 152;
const DURATION = 1300;

const unit = MARK / markGrid.size;
const { coin } = markGrid;

/** Covers the app until it is ready, then fades out when it is removed. */
export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const still = useReducedMotion();

  useEffect(() => {
    const timer = setTimeout(onDone, still ? 0 : DURATION);
    return () => clearTimeout(timer);
  }, [onDone, still]);

  return (
    <Animated.View
      // Our logo is now drawn in the same place, so the phone's own splash can go.
      onLayout={() => SplashScreen.hide()}
      exiting={FadeOut.duration(250)}
      accessible
      accessibilityLabel="Chakam"
      style={styles.screen}
    >
      <Animated.View style={[styles.mark, !still && moves.mark]}>
        <LogoRing size={MARK} />
        <Animated.View style={[styles.coin, !still && moves.coin]} />
      </Animated.View>
      {/* Placed below the mark without moving it, so the mark stays in the exact centre. */}
      <View style={styles.nameArea}>
        <Animated.View style={!still && moves.name}>
          <LogoName width={219} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ground,
  },
  mark: { width: MARK, height: MARK },
  coin: {
    position: 'absolute',
    left: (coin.x - coin.r - markGrid.x) * unit,
    top: (coin.y - coin.r - markGrid.y) * unit,
    width: coin.r * 2 * unit,
    height: coin.r * 2 * unit,
    borderRadius: coin.r * unit,
    backgroundColor: color.landed,
  },
  nameArea: { position: 'absolute', top: '50%', marginTop: MARK / 2 + 30 },
});

// Reanimated reads these itself, so they cannot go through StyleSheet.create.
const moves = {
  // The coin leaves, drops into the C, and settles.
  coin: {
    animationName: {
      '0%': { transform: [{ translateX: 0 }, { translateY: 0 }] },
      '30%': { transform: [{ translateX: 121 }, { translateY: -155 }] },
      '62%': { transform: [{ translateX: -12 }, { translateY: 5 }] },
      '76%': { transform: [{ translateX: 5 }, { translateY: -3 }] },
      '100%': { transform: [{ translateX: 0 }, { translateY: 0 }] },
    },
    animationDuration: 1100,
    animationTimingFunction: 'ease-in-out',
    animationFillMode: 'both',
  },
  // The C reacts when the coin hits it.
  mark: {
    animationName: {
      '0%': { transform: [{ scale: 1 }] },
      '58%': { transform: [{ scale: 1 }] },
      '68%': { transform: [{ scale: 1.07 }] },
      '100%': { transform: [{ scale: 1 }] },
    },
    animationDuration: 1100,
    animationFillMode: 'both',
  },
  name: {
    animationName: {
      '0%': { opacity: 0, transform: [{ translateY: 14 }] },
      '55%': { opacity: 0, transform: [{ translateY: 14 }] },
      '95%': { opacity: 1, transform: [{ translateY: 0 }] },
      '100%': { opacity: 1, transform: [{ translateY: 0 }] },
    },
    animationDuration: DURATION,
    animationFillMode: 'both',
  },
} satisfies Record<string, CSSAnimationProperties>;
