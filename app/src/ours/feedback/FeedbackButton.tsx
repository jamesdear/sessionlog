import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { ActivityIndicator, StyleSheet, Switch, TextInput, useWindowDimensions, View } from 'react-native';
import { closeSheet, openSheet, toast } from '../../components/Sheet';
import { Button, Chip, Press, T } from '../../components/ui';
import { colors, radius, space, type } from '../../theme';
import { sendReport, type Report } from './api';
import { deviceInfo, watchErrors } from './context';
import { captureScreen } from './shot';

/**
 * Bugs and ideas, from any screen: a small tab on the right edge (drag it up or down out of
 * the way). Pressing it takes a picture of the screen first (web only for now, shot.ts), then
 * asks what's up. The report says which screen it came from, with its params, the last few
 * screens before it and the last errors the app logged (server/feedback.py keeps it; admins
 * read it under Account → Reports).
 */

type Nav = { getCurrentRoute(): { name: string; params?: object } | undefined };

export function FeedbackButton({ nav }: { nav: Nav }) {
  const { height } = useWindowDimensions();
  const [top, setTop] = useState(0.62); // a share of the window's height
  const [busy, setBusy] = useState(false);
  useEffect(watchErrors, []);

  const [drag, setDrag] = useState(0); // px, while being dragged
  const clamp = (v: number) => Math.max(0.1, Math.min(0.88, v));
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([-6, 6])
    .onUpdate((e) => setDrag(e.translationY))
    .onEnd((e) => {
      setTop(clamp(top + e.translationY / height));
      setDrag(0);
    });

  const open = async () => {
    if (busy) return;
    const route = nav.getCurrentRoute();
    setBusy(true);
    const shot = await captureScreen();
    setBusy(false);
    openSheet(<FeedbackSheet screen={route?.name ?? 'unknown'} params={route?.params} shot={shot} />);
  };

  return (
    <GestureDetector gesture={pan}>
      <View nativeID="feedback-button" style={[s.tab, { top: clamp(top + drag / height) * height }]}>
        <Press onPress={open} style={s.press} accessibilityLabel="Report a bug or an idea" ripple="rgba(255,255,255,0.2)">
          {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="bug-outline" size={18} color="#fff" />}
        </Press>
      </View>
    </GestureDetector>
  );
}

function FeedbackSheet({ screen, params, shot }: { screen: string; params: unknown; shot: string | null }) {
  const [kind, setKind] = useState<Report['kind']>('bug');
  const [text, setText] = useState('');
  const [withShot, setWithShot] = useState(!!shot);
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    try {
      await sendReport({
        kind,
        text: text.trim(),
        screen,
        params,
        shot: withShot ? shot : null,
        device: deviceInfo(),
      });
      closeSheet();
      toast(kind === 'bug' ? 'Thanks — bug reported' : 'Thanks — idea sent', 'send');
    } catch (e) {
      toast((e as Error).message, 'error');
      setSending(false);
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <T v="h2">Tell us</T>
      <View style={s.row}>
        <Chip label="Something’s wrong" icon="bug-outline" active={kind === 'bug'} onPress={() => setKind('bug')} />
        <Chip label="An idea" icon="bulb-outline" active={kind === 'idea'} onPress={() => setKind('idea')} />
      </View>
      <TextInput
        style={s.input}
        multiline
        placeholder={kind === 'bug' ? 'What happened, and what did you expect?' : 'What would make it better?'}
        placeholderTextColor={colors.text3}
        value={text}
        onChangeText={setText}
        maxLength={5000}
      />
      {shot ? (
        <View style={s.shotRow}>
          <Image source={shot} style={s.thumb} contentFit="cover" contentPosition="top" />
          <View style={{ flex: 1 }}>
            <T v="h3">Include the screen</T>
            <T v="small" color={colors.text3}>
              {screenLabel(screen)}, as it was
            </T>
          </View>
          <Switch value={withShot} onValueChange={setWithShot} />
        </View>
      ) : (
        <T v="small" color={colors.text3}>
          Sent with: the screen you were on ({screenLabel(screen)}) and your device.
        </T>
      )}
      <Button label="Send" icon="send" onPress={send} loading={sending} disabled={!text.trim()} />
    </View>
  );
}

const screenLabel = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2');

const s = StyleSheet.create({
  tab: { position: 'absolute', right: 0 },
  press: {
    width: 32,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(1,0,36,0.55)',
    borderTopLeftRadius: radius.md,
    borderBottomLeftRadius: radius.md,
  },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  input: {
    ...type.body,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.sm,
    padding: space.md,
    minHeight: 110,
    textAlignVertical: 'top',
  },
  shotRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  thumb: {
    width: 48,
    height: 80,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line2,
  },
});
