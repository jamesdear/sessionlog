import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { AppState } from 'react-native';

/**
 * The timer's cues: a short tick for the 3-2-1 count-in, a long high tone to go, a long low one to stop,
 * each with a vibration. They play over any music, which keeps playing (mixWithOthers).
 * Only in the app: away from it the timer's notifications (alerts.ts) cue instead.
 */

const here = () => AppState.currentState === 'active';

let players: { tick: AudioPlayer; go: AudioPlayer; stop: AudioPlayer } | null = null;

function load() {
  if (players) return players;
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
  players = {
    tick: createAudioPlayer(require('../../../assets/sounds/tick.wav')),
    go: createAudioPlayer(require('../../../assets/sounds/go.wav')),
    stop: createAudioPlayer(require('../../../assets/sounds/stop.wav')),
  };
  return players;
}

function play(p: AudioPlayer) {
  try {
    void p.seekTo(0);
    p.play();
  } catch {
    // a cue that can't play shouldn't stop the timer
  }
}

export const cue = {
  /** Load the sounds ahead of the first cue. */
  warm: () => void load(),
  tick: () => {
    if (!here()) return;
    play(load().tick);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  },
  go: () => {
    if (!here()) return;
    play(load().go);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  },
  stop: () => {
    if (!here()) return;
    play(load().stop);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  },
  release: () => {
    if (!players) return;
    players.tick.remove();
    players.go.remove();
    players.stop.remove();
    players = null;
  },
};
