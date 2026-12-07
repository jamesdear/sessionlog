// SessionLog's design tokens (chosen 2026-12-07): bright teal on white and a cool off-white,
// with deep teal-black for the front page and sign-in; green for a send and gold for a
// flash. Type is Barlow, with Barlow Condensed for grades, numbers and big headings.
export const colors = {
  ink: '#13252A', // the strongest text, and dark surfaces
  ink2: '#1F363C',
  ink3: '#3C555B',
  ink4: '#5B6E72',
  hero: '#0F2A2E', // the dark of the front page and sign-in
  bg: '#F5F7F7',
  card: '#FFFFFF',
  line: '#E3EAEA',
  line2: '#D0DBDB',
  text: '#13252A',
  text2: '#5B6E72',
  text3: '#7C8D91',
  textOnDark: '#FFFFFF',
  textOnDark2: '#A3B7BA',
  send: '#2E7D32', // forest: deeper than the teal, so the two never blur
  sendOnDark: '#6FCF75', // a send on a dark surface
  sendSoft: '#DFF0E0',
  flash: '#F5B400',
  flashSoft: '#FFF1C2',
  accent: '#00A396', // filled buttons and cards, what's selected
  accentText: '#00877A', // links and small teal text on white (the fill is too light for it)
  accentSoft: '#DDF4F1',
  accentOnDark: '#3EE0CF', // a link or highlight on a dark surface
  brand: '#00A396', // the icon's tile
  purple: '#8C6BD1',
  danger: '#D64545',
} as const;

export const fonts = {
  regular: 'Barlow_400Regular',
  medium: 'Barlow_500Medium',
  semibold: 'Barlow_600SemiBold',
  bold: 'Barlow_700Bold',
  condSemibold: 'BarlowCondensed_600SemiBold',
  condBold: 'BarlowCondensed_700Bold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

export const type = {
  display: { fontFamily: fonts.condBold, fontSize: 34, lineHeight: 38 },
  h1: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30 },
  h2: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24 },
  h3: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  bodyMed: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  smallMed: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.4 },
  grade: { fontFamily: fonts.condBold, fontSize: 22, lineHeight: 26 },
  stat: { fontFamily: fonts.condBold, fontSize: 26, lineHeight: 30 },
} as const;
