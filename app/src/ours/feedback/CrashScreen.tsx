import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, T } from '../../components/ui';
import { colors, space } from '../../theme';
import { reportCrash } from './crash';

/**
 * In place of the app when a screen fails to draw: what happened, that it's been reported,
 * and a way out (reload the page; on the phone, start the app's screens again). Without it,
 * a render error leaves a blank page.
 */
export class CrashScreen extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportCrash(error, 'screen', info.componentStack?.slice(0, 1500) ?? undefined);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const again = () => (Platform.OS === 'web' ? window.location.reload() : this.setState({ error: null }));
    return (
      <View style={s.page}>
        <Ionicons name="warning-outline" size={40} color={colors.danger} />
        <T v="h2" style={{ marginTop: space.md }}>
          Something went wrong
        </T>
        <T v="body" color={colors.text2} style={s.center}>
          It’s been reported automatically. Nothing you logged is lost.
        </T>
        <Button label={Platform.OS === 'web' ? 'Reload' : 'Try again'} icon="refresh" onPress={again} style={{ marginTop: space.lg, alignSelf: 'stretch' }} />
        <ScrollView style={s.detail}>
          <T v="small" color={colors.text3}>
            {error.message}
          </T>
        </ScrollView>
      </View>
    );
  }
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  center: { textAlign: 'center', marginTop: space.sm },
  detail: { maxHeight: 120, marginTop: space.lg, alignSelf: 'stretch' },
});
