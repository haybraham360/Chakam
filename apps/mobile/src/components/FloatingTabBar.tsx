import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { color, space } from '@/theme';

import { TabBar, type TabBarProps } from './TabBar';

const BAR = 66;
const useBottom = () => Math.max(useSafeAreaInsets().bottom, space.lg) + space.sm;

/** How much room a screen leaves at the end, so its last row is not under the tab bar. */
export const useTabBarSpace = () => useBottom() + BAR + space.xxl;

/** Sits on top of the screen, which fades out behind it. */
export function FloatingTabBar<Key extends string>(props: TabBarProps<Key>) {
  const paddingBottom = useBottom();
  return (
    <View style={[styles.bar, { paddingBottom }]} pointerEvents="box-none">
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
        <Defs>
          <LinearGradient id="fade" x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0} stopColor={color.ground} stopOpacity={0} />
            <Stop offset={0.45} stopColor={color.ground} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#fade)" />
      </Svg>
      <TabBar {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: space.xxl,
    paddingHorizontal: space.xl,
  },
});
