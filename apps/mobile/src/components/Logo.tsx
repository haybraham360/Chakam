import Svg, { Circle, G, Path } from 'react-native-svg';

import { color } from '@/theme';

import { letters } from './logoLetters';

/** The mark is drawn on an 88 by 88 grid that starts at 5, 9. */
export const markGrid = { x: 5, y: 9, size: 88, coin: { x: 79.89, y: 41.03, r: 13 } };

const ring = (
  <Path
    d="M75.74 64.61A31 31 0 1 1 61.55 25.63"
    fill="none"
    stroke={color.yellow}
    strokeWidth={22}
  />
);

const name = (
  <G fill={color.text} transform="translate(108 75) scale(0.05867 -0.05867)">
    {letters.map(({ x, d }) => (
      <Path key={x} d={d} transform={`translate(${x} 0)`} />
    ))}
  </G>
);

/** The C without its coin, for the splash, which moves the coin by itself. */
export function LogoRing({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="5 9 88 88">
      {ring}
    </Svg>
  );
}

export function LogoName({ width }: { width: number }) {
  return (
    <Svg width={width} height={(width * 52) / 306} viewBox="108 28 306 52">
      {name}
    </Svg>
  );
}

/** The full logo. For dark or berry backgrounds only, never yellow. */
export function Logo({ height = 36 }: { height?: number }) {
  return (
    <Svg width={(height * 409) / 88} height={height} viewBox="5 9 409 88">
      {ring}
      <Circle cx={markGrid.coin.x} cy={markGrid.coin.y} r={markGrid.coin.r} fill={color.landed} />
      {name}
    </Svg>
  );
}
