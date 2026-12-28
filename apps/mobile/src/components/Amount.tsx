import { formatNaira, speakNaira, type Kobo } from '@chakam/shared';

import type { color } from '@/theme';

import { AppText } from './AppText';

type Props = {
  kobo: Kobo;
  variant?: 'hero' | 'amount' | 'title';
  tone?: keyof typeof color;
};

/** Takes kobo, never naira. A long amount shrinks to stay on one line. */
export function Amount({ kobo, variant = 'amount', tone }: Props) {
  return (
    <AppText
      variant={variant}
      tone={tone}
      accessibilityRole="text"
      accessibilityLabel={speakNaira(kobo)}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.4}
    >
      {formatNaira(kobo)}
    </AppText>
  );
}
