import { StyleSheet } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { color } from '@/theme';

/**
 * The berry glow. Use it on Welcome and Home only.
 *
 * The design is an oval, 120% of the width by 62% of the height. Drawing a circle on a 31 by 60
 * grid and stretching the grid to the screen gives that oval on any phone.
 */
export function GlowBackground() {
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      width="100%"
      height="100%"
      viewBox="0 0 31 60"
      preserveAspectRatio="none"
      pointerEvents="none"
    >
      <Defs>
        <RadialGradient id="glow" gradientUnits="userSpaceOnUse" cx={15.5} cy={-4.8} r={37.2}>
          <Stop offset={0} stopColor="#F0407F" />
          <Stop offset={0.34} stopColor={color.berry} />
          <Stop offset={0.68} stopColor="#6E0F4B" />
          <Stop offset={1} stopColor={color.ground} />
        </RadialGradient>
      </Defs>
      <Rect width={31} height={60} fill="url(#glow)" />
    </Svg>
  );
}
