import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, T } from '../../components/ui';
import { colors, fonts, radius, space } from '../../theme';
import { PASSWORD_SIGN_IN as OTHER } from '../sources';

/**
 * Signing in on the phone: with another service's login where that's a way in (sources:
 * PASSWORD_SIGN_IN). SessionLog's own accounts (Google, an emailed code) are on the web for now.
 */

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pw = useRef<React.ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (!email || !password || !OTHER) return;
    setBusy(true);
    setError(null);
    try {
      await OTHER.signIn(email, password);
    } catch (e: any) {
      setError(e?.message ?? 'Sign-in failed');
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="height" style={[s.root, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + space.lg }]}>
      <View style={s.brand}>
        <View style={s.logo}>
          <MaterialCommunityIcons name="hand-back-right" size={30} color={colors.navy} />
        </View>
        <T v="display" color="#fff" style={{ marginTop: space.lg }}>
          sessionlog
        </T>
        <T v="body" color={colors.textOnDark2} style={{ marginTop: space.xs }}>
          Log, track and level up your climbing.
        </T>
      </View>

      {!OTHER ? (
        <T v="body" color={colors.textOnDark2}>
          The phone app can’t sign in yet. Use SessionLog on the web.
        </T>
      ) : (
        <View style={{ gap: space.md }}>
          <TextInput
            style={s.input}
            placeholder="Email"
            placeholderTextColor={colors.textOnDark2}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            returnKeyType="next"
            value={email}
            onChangeText={setEmail}
            onSubmitEditing={() => pw.current?.focus()}
          />
          <TextInput
            ref={pw}
            style={s.input}
            placeholder="Password"
            placeholderTextColor={colors.textOnDark2}
            secureTextEntry
            autoComplete="password"
            returnKeyType="go"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
          />
          {error ? (
            <T v="smallMed" color="#FF8A8D">
              {error}
            </T>
          ) : null}
          <Button label="Sign in" tone="send" loading={busy} disabled={!email || !password} onPress={submit} style={{ marginTop: space.sm }} />
          <T v="small" color={colors.textOnDark2} style={{ textAlign: 'center', marginTop: space.md }}>
            {`Sign in with your ${OTHER.name} account. ${OTHER.note}`}
          </T>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy, paddingHorizontal: space.xl, justifyContent: 'space-between' },
  brand: { alignItems: 'flex-start', marginTop: space.xxl },
  logo: { width: 56, height: 56, borderRadius: 16, backgroundColor: colors.sendBright, alignItems: 'center', justifyContent: 'center' },
  input: {
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.navy2,
    borderWidth: 1,
    borderColor: colors.navy3,
    paddingHorizontal: space.lg,
    color: '#fff',
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
