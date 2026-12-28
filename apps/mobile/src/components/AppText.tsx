import { StyleSheet, Text, type TextProps } from 'react-native';

import { color, font, size } from '@/theme';

export type TextVariant = 'hero' | 'amount' | 'title' | 'heading' | 'body' | 'label' | 'small';

type Props = TextProps & {
  variant?: TextVariant;
  tone?: keyof typeof color;
};

/** The only component that draws text, so every size and font is decided here. */
export function AppText({ variant = 'body', tone = 'text', style, ...props }: Props) {
  const display = variant === 'hero' || variant === 'amount' || variant === 'title';
  return (
    <Text
      accessibilityRole={variant === 'title' || variant === 'heading' ? 'header' : undefined}
      // Display text is already large, so it stops growing at 130%. Body text has no limit.
      maxFontSizeMultiplier={display ? 1.3 : undefined}
      {...props}
      style={[styles[variant], { color: color[tone] }, style]}
    />
  );
}

const styles = StyleSheet.create({
  hero: { fontFamily: font.display, fontSize: size.hero, lineHeight: 66, letterSpacing: -2 },
  amount: { fontFamily: font.display, fontSize: size.amount, lineHeight: 52, letterSpacing: -1.6 },
  title: { fontFamily: font.display, fontSize: size.title, lineHeight: 31, letterSpacing: -0.9 },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 },
  body: { fontFamily: font.regular, fontSize: size.body, lineHeight: 22 },
  label: { fontFamily: font.semibold, fontSize: size.body, lineHeight: 22 },
  small: { fontFamily: font.regular, fontSize: size.small, lineHeight: 20 },
});
