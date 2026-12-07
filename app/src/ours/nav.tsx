import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNavigationContainerRef, NavigationContainer, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import React from 'react';
import { SOURCES } from './sources';
import { FeedbackButton } from './feedback/FeedbackButton';
import { noteScreen } from './feedback/context';
import { registerServerSources } from './serverSources';
import { migrateFromHangboard } from './training/store';
import { registerSheetMirrors } from './sheetMirrors';
import { navTheme, tabBarOptions } from '../navTheme';
import AccountScreen from './screens/AccountScreen';
import ApiKeysScreen from './screens/ApiKeysScreen';
import TrainingScreen from './screens/TrainingScreen';
import TrainingFreeScreen from './screens/TrainingFreeScreen';
import TrainingTimerScreen from './screens/TrainingTimerScreen';
import TrainingWorkoutScreen from './screens/TrainingWorkoutScreen';
import type { FreeSetup } from './training/free';
import type { Workout } from './training/workouts';
import HomeScreen from './screens/HomeScreen';
import HomeLabScreen from './screens/HomeLabScreen';
import LogScreen from './screens/LogScreen';
import LoginScreen from './screens/LoginScreen';
import PeopleScreen from './screens/PeopleScreen';
import PersonalDataScreen from './screens/PersonalDataScreen';
import PlaceScreen from './screens/PlaceScreen';
import PlacesScreen from './screens/PlacesScreen';
import ReportsScreen from './screens/ReportsScreen';
import SessionClimbScreen from './screens/SessionClimbScreen';
import SessionScreen from './screens/SessionScreen';
import SiteActivityScreen from './screens/SiteActivityScreen';
import VenuesScreen from './screens/VenuesScreen';
import { GymHistoryScreen, GymNewScreen, GymRoutesScreen } from './screens/GymBuildScreens';

/**
 * SessionLog: our own app (see ../App.tsx).
 *
 *   Home     start a session, the last one, how often I train
 *   Log      every session to drill into, and the stats across them
 *   Places   where I train; a gym opens its page
 *   Account  who I am, linked accounts, my data, settings
 *
 * The gym's routes (floorplan or list) open only inside a session (SessionClimb).
 */

export type TabParams = { Home: undefined; Log: undefined; Places: undefined; Account: undefined };

export type RootParams = {
  Login: undefined;
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Session: { id: string };
  /** Bouldering inside a session: the floorplan under the session's header. */
  SessionClimb: { id: string };
  /** Training inside a (stored) session: the kit here, and a workout to run. */
  Training: { sessionId: string };
  TrainingTimer: { sessionId: string; workoutId: string };
  /** Training without a plan: an exercise at a time, timed, as many sets as you like. */
  TrainingFree: { sessionId: string; preset?: FreeSetup };
  /** `id`: change one of yours; `copyOf`: a copy of any; neither: a new one. */
  /** `draft`: a workout made from sets you did, to name and save. */
  TrainingWorkout: { id?: string; copyOf?: string; draft?: Workout };
  /** `then`: after choosing, start a session there, or move the session with this id there. */
  Venues: { then?: 'start' | { change: string } } | undefined;
  /** A gym's page. */
  Place: { venueId: string };
  /** Gyms built by climbers (screens/GymBuildScreens): a new one, its routes, its history. */
  GymNew: undefined;
  GymRoutes: { venueId: string };
  GymHistory: { venueId: string };
  PersonalData: undefined;
  /** Who uses the website (admins only, web). */
  SiteActivity: undefined;
  /** Bugs and ideas people sent with the button on every screen (admins only). */
  Reports: undefined;
  /** Who's invited, and who has the private and admin roles (admins only). */
  People: undefined;
  /** Keys for scripts and tools to reach SessionLog as me (web). */
  ApiKeys: undefined;
  /** Home as made-up people, to try out what it shows (development only). */
  HomeLab: undefined;
};
export type ScreenProps<K extends keyof RootParams> = NativeStackScreenProps<RootParams, K>;

// the read-only sources, each its own tab in the Google Sheet when ticked
registerSheetMirrors();
registerServerSources();
// the hangboard becomes training, once, before anything reads either (ours/training/store.ts)
migrateFromHangboard();

// each source that keeps itself fresh (a fixed list: hooks run in the same order every render)
const AUTO_SYNC = SOURCES.flatMap((s) => (s.useAutoSync ? [s.useAutoSync] : []));

const Stack = createNativeStackNavigator<RootParams>();
const Tab = createBottomTabNavigator<TabParams>();

function Tabs() {
  for (const src of AUTO_SYNC) src();
  return (
    <Tab.Navigator initialRouteName="Home" backBehavior="initialRoute" screenOptions={tabBarOptions}>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'home' : 'home-outline'} size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Log"
        component={LogScreen}
        options={{ tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'book' : 'book-outline'} size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Places"
        component={PlacesScreen}
        options={{ tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'location' : 'location-outline'} size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Account"
        component={AccountScreen}
        options={{ tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} /> }}
      />
    </Tab.Navigator>
  );
}

const navRef = createNavigationContainerRef<RootParams>();

export function OursRoot({ signedIn }: { signedIn: boolean }) {
  return (
    <NavigationContainer ref={navRef} theme={navTheme} onReady={() => noteScreen(navRef.getCurrentRoute()?.name)} onStateChange={() => noteScreen(navRef.getCurrentRoute()?.name)}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: navTheme.colors.background }, statusBarStyle: 'dark' }}>
        {signedIn ? (
          <>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="Session" component={SessionScreen} />
            <Stack.Screen name="SessionClimb" component={SessionClimbScreen} options={{ animation: 'fade_from_bottom', statusBarStyle: 'light' }} />
            <Stack.Screen name="Training" component={TrainingScreen} />
            <Stack.Screen name="TrainingFree" component={TrainingFreeScreen} options={{ animation: 'fade_from_bottom', gestureEnabled: false }} />
            <Stack.Screen name="TrainingTimer" component={TrainingTimerScreen} options={{ animation: 'fade_from_bottom', gestureEnabled: false }} />
            <Stack.Screen name="TrainingWorkout" component={TrainingWorkoutScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="Venues" component={VenuesScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="Place" component={PlaceScreen} options={{ statusBarStyle: 'light' }} />
            <Stack.Screen name="GymNew" component={GymNewScreen} />
            <Stack.Screen name="GymRoutes" component={GymRoutesScreen} />
            <Stack.Screen name="GymHistory" component={GymHistoryScreen} />
            <Stack.Screen name="PersonalData" component={PersonalDataScreen} />
            <Stack.Screen name="SiteActivity" component={SiteActivityScreen} />
            <Stack.Screen name="Reports" component={ReportsScreen} />
            <Stack.Screen name="People" component={PeopleScreen} />
            <Stack.Screen name="ApiKeys" component={ApiKeysScreen} />
            {__DEV__ ? <Stack.Screen name="HomeLab" component={HomeLabScreen} /> : null}
          </>
        ) : (
          <Stack.Screen name="Login" component={LoginScreen} options={{ animation: 'fade', statusBarStyle: 'light' }} />
        )}
      </Stack.Navigator>
      {signedIn ? <FeedbackButton nav={navRef} /> : null}
    </NavigationContainer>
  );
}
