import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { DefaultTheme } from '@react-navigation/native';
import { colors, fonts } from './theme';

/** Navigation styling both apps start from (each app's nav.tsx may stop using it). */
export const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.blue, card: colors.card, text: colors.text, border: colors.line },
};

export const tabBarOptions: BottomTabNavigationOptions = {
  headerShown: false,
  lazy: true,
  freezeOnBlur: true,
  tabBarActiveTintColor: '#2C8DFF',
  tabBarInactiveTintColor: '#8E8E98',
  tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
  tabBarStyle: { borderTopColor: colors.line, backgroundColor: colors.card },
  animation: 'shift',
};
