import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansCondensed_600SemiBold, IBMPlexSansCondensed_700Bold } from '@expo-google-fonts/ibm-plex-sans-condensed';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableFreeze } from 'react-native-screens';
import { hasGymApp, onAuthChange, restoreSession } from './src/api/client';
import { sheetOpen, SheetHost, ToastHost } from './src/components/Sheet';
import { startPullToReload } from './src/lib/pullToReload';
import { CrashScreen } from './src/ours/feedback/CrashScreen';
import { watchCrashes } from './src/ours/feedback/crash';
import { OursRoot } from './src/ours/nav';
import { startSyncEngine, syncNow } from './src/personal/sync';
import { clearCache } from './src/store/cache';
import { usePersonal } from './src/store/local';

/** A linked gym app is a backend only where it's signed in to. */
function gymAppBackend() {
  if (!hasGymApp() && usePersonal.getState().gymApp) usePersonal.getState().patch({ gymApp: false });
}

/**
 * The web build: only our app, so the app switch isn't read here. Metro picks this file over
 * App.tsx on web.
 */
enableFreeze(true); // unfocused screens stop re-rendering
startSyncEngine(); // in-app backend → remote datastore (no-op unless one is connected)
SplashScreen.preventAutoHideAsync().catch(() => {});
watchCrashes(); // errors nothing caught report themselves (ours/feedback/crash.ts)
startPullToReload(() => !sheetOpen()); // added to home screen there's no browser reload

export default function App() {
  const [fontsLoaded] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
    IBMPlexSansCondensed_600SemiBold,
    IBMPlexSansCondensed_700Bold,
  });
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    restoreSession().then((v) => {
      gymAppBackend();
      setSignedIn(v);
      if (v) void syncNow();
    });
    return onAuthChange((v) => {
      if (!v) clearCache();
      gymAppBackend();
      setSignedIn(v);
      if (v) void syncNow();
    });
  }, []);

  const ready = fontsLoaded && signedIn !== null;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <CrashScreen>
          <OursRoot signedIn={!!signedIn} />
        </CrashScreen>
        <SheetHost />
        <ToastHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
