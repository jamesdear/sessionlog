import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexSansCondensed_600SemiBold, IBMPlexSansCondensed_700Bold } from '@expo-google-fonts/ibm-plex-sans-condensed';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableFreeze } from 'react-native-screens';
import { onAuthChange, restoreSession } from './src/api/client';
import { SheetHost, ToastHost } from './src/components/Sheet';
import { OursRoot } from './src/ours/nav';
import { CrashScreen } from './src/ours/feedback/CrashScreen';
import { startSyncEngine, syncNow } from './src/personal/sync';
import { clearCache } from './src/store/cache';

/** SessionLog on the phone (Metro picks App.web.tsx on the web). */
enableFreeze(true); // unfocused screens stop re-rendering
startSyncEngine(); // in-app backend → remote datastore (no-op unless one is connected)
SplashScreen.preventAutoHideAsync().catch(() => {});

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
      setSignedIn(v);
      if (v) void syncNow();
    });
    return onAuthChange((v) => {
      if (!v) clearCache();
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
