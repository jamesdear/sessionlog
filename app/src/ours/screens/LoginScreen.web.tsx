import React, { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signedIn } from '../../api/client';
import { sendCode, signInCode, signInGoogle } from '../../api/session';
import { Button, Press, T } from '../../components/ui';
import { colors, fonts, radius, space } from '../../theme';

/**
 * Signing in on the web: with Google, or a code sent by email (server/accounts.py). Nothing else:
 * another service's password never comes through this site.
 */

/** The app's own icon, as on the home screen. */
const ICON = require('../../../assets/icon.png');

const CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
/** Whether the server lets in only the people on its list (server/access.py): the build says. */
const INVITE_ONLY = process.env.EXPO_PUBLIC_INVITE_ONLY === '1';
let gis: Promise<any> | null = null;
function loadGis(): Promise<any> {
  gis ??= new Promise((resolve, reject) => {
    const w = window as any;
    if (w.google?.accounts?.id) return resolve(w.google.accounts.id);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(w.google.accounts.id);
    s.onerror = () => {
      gis = null;
      reject(new Error("Couldn't reach Google. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return gis;
}

type Stage = 'start' | 'code';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>('start');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e: any) {
      setError(e?.message ?? 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    run(async () => {
      if (!email.trim()) return;
      setNote(await sendCode(email.trim()));
      setCode('');
      setStage('code');
    });
  const enter = () =>
    run(async () => {
      await signInCode(email.trim(), code);
      signedIn();
    });

  return (
    <KeyboardAvoidingView behavior="height" style={[s.root, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + space.lg }]}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.brand}>
          <Image source={ICON} style={s.logo} accessibilityLabel="SessionLog" />
          <T v="display" color="#fff" style={{ marginTop: space.lg }}>
            sessionlog
          </T>
          <T v="body" color={colors.textOnDark2} style={{ marginTop: space.xs }}>
            Log, track and level up your climbing.
          </T>
        </View>

        <View style={{ gap: space.md }}>
          {stage === 'start' ? (
            <>
              {CLIENT_ID ? (
                <>
                  <GoogleButton onError={setError} />
                  <View style={s.or}>
                    <View style={s.rule} />
                    <T v="small" color={colors.textOnDark2}>
                      or
                    </T>
                    <View style={s.rule} />
                  </View>
                </>
              ) : null}
              <TextInput
                style={s.input}
                placeholder="Your email"
                placeholderTextColor={colors.textOnDark2}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                returnKeyType="send"
                value={email}
                onChangeText={setEmail}
                onSubmitEditing={ask}
              />
              <Button label="Email me a code" loading={busy} disabled={!email.trim()} onPress={ask} />
            </>
          ) : (
            <>
              <T v="body" color="#fff">
                {note ?? 'A code is on its way.'}
              </T>
              <T v="small" color={colors.textOnDark2}>
                {`Sent to ${email.trim()}. It works for 10 minutes.`}
              </T>
              <TextInput
                style={[s.input, s.code]}
                placeholder="123456"
                placeholderTextColor={colors.ink4}
                autoComplete="one-time-code"
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={6}
                returnKeyType="go"
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                onSubmitEditing={enter}
                autoFocus
              />
              <Button label="Sign in" loading={busy} disabled={code.length !== 6} onPress={enter} />
              <View style={s.links}>
                <Link label="Use another email" onPress={() => (setStage('start'), setError(null))} />
                <Link label="Send it again" onPress={ask} />
              </View>
            </>
          )}
          {error ? (
            <T v="smallMed" color="#FF8A8D">
              {error}
            </T>
          ) : null}
          {INVITE_ONLY ? (
            <T v="small" color={colors.textOnDark2} style={{ textAlign: 'center' }}>
              SessionLog is invite-only for now.
            </T>
          ) : null}
          <View style={s.links}>
            <Link label="What's SessionLog?" onPress={() => window.location.assign('/?home')} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={s.link}>
      <T v="smallMed" color={colors.accentOnDark}>
        {label}
      </T>
    </Press>
  );
}

/** Google's own button (its rules: their look, their text), drawn into a box here. */
function GoogleButton({ onError }: { onError: (m: string) => void }) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!CLIENT_ID || !width) return;
    let gone = false;
    loadGis()
      .then((id) => {
        const el = box.current as unknown as HTMLElement | null;
        if (gone || !el) return;
        id.initialize({
          client_id: CLIENT_ID,
          callback: async (r: { credential?: string }) => {
            if (!r.credential) return;
            try {
              await signInGoogle(r.credential);
              signedIn();
            } catch (e: any) {
              onError(e?.message ?? 'Google sign-in failed.');
            }
          },
          ux_mode: 'popup',
          context: 'signin',
        });
        el.innerHTML = '';
        id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(400, Math.round(width)) });
      })
      .catch((e) => onError(e.message));
    return () => {
      gone = true;
    };
  }, [width, onError]);
  if (!CLIENT_ID) return null;
  return <View ref={box} style={s.google} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityLabel="Continue with Google" />;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.hero },
  scroll: { flexGrow: 1, paddingHorizontal: space.xl, justifyContent: 'space-between', gap: space.xl },
  brand: { alignItems: 'flex-start', marginTop: space.xxl },
  logo: { width: 56, height: 56, borderRadius: 16 },
  google: { minHeight: 44, alignItems: 'center' },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.ink3 },
  links: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm },
  link: { minHeight: 40, justifyContent: 'center' },
  input: {
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.ink2,
    borderWidth: 1,
    borderColor: colors.ink3,
    paddingHorizontal: space.lg,
    color: '#fff',
    fontFamily: fonts.regular,
    fontSize: 16,
  },
  code: { fontSize: 28, letterSpacing: 8, textAlign: 'center', fontFamily: fonts.semibold },
});
