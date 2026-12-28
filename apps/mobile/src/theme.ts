export const color = {
  ground: '#0B0C10', // screen background, and text on bright colours
  card: '#181A21',
  raised: '#272A33', // round buttons, tab bar, secondary buttons
  border: '#767C8A', // input borders
  text: '#FFFFFF',
  muted: '#A9AEBA', // secondary text
  yellow: '#FFD02E', // main button, account number, Waiting screen
  landed: '#3BE58B', // money has landed, and nothing else
  warn: '#FFA14A', // part paid, returned
  berry: '#D4246B', // glow on Welcome and Home only
};
export const avatar = ['#FF8A3D', '#7FD1FF', '#FFB3D1', '#C9F27B', '#FFD02E', '#B9A6FF'] as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };
export const radius = { input: 20, card: 24, panel: 32, pill: 999 };
export const size = { hero: 58, amount: 46, title: 27, body: 16, small: 14 };

// Each weight is its own font file, so choose a family and never set fontWeight.
export const font = {
  display: 'Unbounded_700Bold',
  regular: 'Geologica_400Regular',
  medium: 'Geologica_500Medium',
  semibold: 'Geologica_600SemiBold',
  bold: 'Geologica_700Bold',
};
