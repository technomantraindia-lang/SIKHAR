/** Sikhar Fleet brand: night navy, the logo's own blues, and white. Other colours only carry a status. */
export const colors = {
  night: '#061227',
  navy: '#0a1e42',
  navySoft: '#12305f',
  onNavy: '#ffffff',
  onNavySoft: '#a9bbd8',
  onNavyLine: 'rgba(169,187,216,0.22)',
  blue: '#0b57f0',
  sky: '#2fb4ff',
  blueTint: '#e9f0fe',
  green: '#0f7a4a',
  greenTint: '#e4f4ec',
  amber: '#96500a',
  amberTint: '#fcf1dc',
  red: '#c8232c',
  redTint: '#fcebec',
  plate: '#f9c80e',
  bg: '#eef1f6',
  card: '#ffffff',
  ink: '#0a1a36',
  inkSoft: '#3c4c67',
  muted: '#586882',
  faint: '#8593aa',
  line: '#e3e8f0',
  border: '#c4cedc'
};

/** Status colours that stay readable on the navy header. */
export const onNavyTones = { blue: '#7cc4ff', green: '#5fdc9f', amber: '#ffc861', red: '#ff9a9f', gray: '#a9bbd8' };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 6, md: 10, lg: 14, pill: 999 };

/** One family for English and Hindi. Each weight is its own font file, so never add fontWeight to these. */
export const font = {
  regular: 'AnekDevanagari_400Regular',
  medium: 'AnekDevanagari_500Medium',
  semibold: 'AnekDevanagari_600SemiBold',
  bold: 'AnekDevanagari_700Bold'
};

/** The font draws capitals a little above the middle of the line. Add this to text centred in a box or beside an icon. */
export const centred = { top: 2 };

/** Text styles. Use these instead of setting sizes and weights in each screen. */
const tabular = ['tabular-nums'];
export const type = {
  display: { fontFamily: font.semibold, fontSize: 32, lineHeight: 40, letterSpacing: -0.5, color: colors.ink, fontVariant: tabular },
  title: { fontFamily: font.semibold, fontSize: 22, lineHeight: 29, color: colors.ink },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24, color: colors.ink },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: colors.inkSoft },
  strong: { fontFamily: font.medium, fontSize: 15, lineHeight: 22, color: colors.ink },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: colors.muted },
  amount: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: colors.ink, fontVariant: tabular }
};
