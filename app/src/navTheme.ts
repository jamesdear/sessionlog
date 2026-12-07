import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { DefaultTheme } from '@react-navigation/native';
import { colors, fonts } from './theme';

/** SessionLog's navigation styling. */
export const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.accent, card: colors.card, text: colors.text, border: colors.line },
};

export const tabBarOptions: BottomTabNavigationOptions = {
  headerShown: false,
  lazy: true,
  freezeOnBlur: true,
  tabBarActiveTintColor: colors.accentText,
  tabBarInactiveTintColor: colors.text3,
  tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
  tabBarStyle: { borderTopColor: colors.line, backgroundColor: colors.card },
  animation: 'shift',
};
