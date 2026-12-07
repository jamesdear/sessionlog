// Design tokens — palette and type ramp derived from FRONTEND.md §5.
export const colors = {
  navy: '#010024',
  navy2: '#161541',
  navy3: '#3D3C60',
  navy4: '#515074',
  bg: '#F1F1F4',
  card: '#FFFFFF',
  line: '#E2E4E9',
  line2: '#D4D6DE',
  text: '#010024',
  text2: '#515074',
  text3: '#8B93A7',
  textOnDark: '#FFFFFF',
  textOnDark2: '#9E9DC1',
  send: '#45D27E',
  sendBright: '#52FF6E',
  sendSoft: '#E3F8EC',
  flash: '#FEC61A',
  flashSoft: '#FFF4CC',
  blue: '#0075FF',
  blueSoft: '#E5F0FF',
  purple: '#BB6BD9',
  danger: '#E5484D',
} as const;

export const fonts = {
  regular: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  semibold: 'IBMPlexSans_600SemiBold',
  bold: 'IBMPlexSans_700Bold',
  condSemibold: 'IBMPlexSansCondensed_600SemiBold',
  condBold: 'IBMPlexSansCondensed_700Bold',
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
