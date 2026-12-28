import Svg, { Path } from 'react-native-svg';

import { color } from '@/theme';

// Drawn on a 24 by 24 grid, copied from the designs.
const paths = {
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  check: 'M5 12.5l4.5 4.5L19 7',
  alert: 'M12 5v9M12 18.5v.2',
  clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  plus: 'M12 5v14M5 12h14',
  down: 'M12 5v14M6 13l6 6 6-6',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  chart: 'M6 19v-7M12 19V5M18 19v-4',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  list: 'M5 7h14M5 12h14M5 17h9',
  bank: 'M4 10l8-6 8 6zM6 10v8M10 10v8M14 10v8M18 10v8M4 20h16',
  shop: 'M4 10l1.5-6h13L20 10M5 10v10h14V10M10 20v-6h4v6',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM5 20c1-4 4-5 7-5s6 1 7 5',
  face: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 10v1M15 10v1M9 15c2 1.6 4 1.6 6 0',
  delete: 'M9 5h11v14H9l-6-7zM12 9.5l5 5M17 9.5l-5 5',
  offline: 'M4 4l16 16M8.5 15.5a5 5 0 017 0M5 12a10 10 0 014-2.4M19 12a10 10 0 00-5-2.7M12 19v.2',
};

export type IconName = keyof typeof paths;

type Props = { name: IconName; size?: number; tone?: keyof typeof color; weight?: number };

/** Decoration only. The label belongs on the button or text next to it. */
export function Icon({ name, size = 22, tone = 'text', weight = 2.2 }: Props) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={paths[name]}
        stroke={color[tone]}
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
