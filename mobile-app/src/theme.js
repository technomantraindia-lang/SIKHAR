export const colors = {
  navy: '#0d2140',
  navySoft: '#1c3560',
  onNavy: '#ffffff',
  onNavySoft: '#b8c7e0',
  blue: '#1257e0',
  blueTint: '#e8f0ff',
  green: '#157347',
  greenTint: '#e3f5ea',
  amber: '#9a4b06',
  amberTint: '#fdf0d5',
  red: '#c9252d',
  redTint: '#fdeaea',
  plate: '#f9c80e',
  bg: '#f2f5f9',
  card: '#ffffff',
  ink: '#0c1c34',
  inkSoft: '#42526b',
  muted: '#5b6b82',
  faint: '#8c9ab0',
  line: '#e6ebf2',
  border: '#c9d3e0'
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

/** Text styles. Use these instead of setting sizes and weights in each screen. */
export const type = {
  display: { fontSize: 34, fontWeight: '700', letterSpacing: -0.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  title: { fontSize: 24, fontWeight: '700', color: colors.ink },
  heading: { fontSize: 17, fontWeight: '700', color: colors.ink },
  body: { fontSize: 15, lineHeight: 21, color: colors.inkSoft },
  strong: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.ink },
  small: { fontSize: 13, lineHeight: 18, color: colors.muted },
  amount: { fontSize: 15, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] }
};
