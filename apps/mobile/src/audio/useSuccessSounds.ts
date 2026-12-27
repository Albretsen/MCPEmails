import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { createContext, useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

// One preloaded track keeps the flight and checkmark in sync even if JS is busy.
const arrival = require('./arrival.wav');

// Practice shares the preloaded player with sign-in, even when its review page has just popped.
export const SuccessSound = createContext<((cue?: 'practice') => () => void) | undefined>(undefined);

export function useSuccessSounds() {
  const player = useAudioPlayer(arrival, { downloadFirst: true, allowsExternalPlayback: false });
  const ready = useRef(false);
  const requested = useRef<symbol | null>(null);

  const stop = useCallback(() => {
    requested.current = null;
    try {
      // Native audio may resume automatically on foreground. Keep this cue
      // muted until the next explicit action, even if native pause raced us.
      player.muted = true;
      player.pause();
      void player.seekTo(0).catch(() => {});
    } catch {
      // The player can already be released during navigation teardown.
    }
  }, [player]);

  useEffect(() => {
    let mounted = true;
    void setAudioModeAsync({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
      shouldPlayInBackground: false,
    }).then(() => { if (mounted) ready.current = true; }, () => {});

    const app = AppState.addEventListener('change', state => {
      if (state !== 'active' && requested.current) stop();
    });
    const playback = player.addListener('playbackStatusUpdate', status => {
      if (status.didJustFinish || (status.playing && !requested.current)) stop();
    });
    return () => {
      mounted = false;
      ready.current = false;
      app.remove();
      playback.remove();
      stop();
    };
  }, [player, stop]);

  return useCallback((cue?: 'practice') => {
    // The approval uses only the short checkmark pop at the end of the flight.
    // Never wait for audio to show a result or let a late seek play after leaving.
    const request = Symbol();
    const cancel = () => { if (requested.current === request) stop(); };
    const begin = () => {
      if (requested.current !== request) return;
      if (AppState.currentState !== 'active') return cancel();
      try {
        player.muted = false;
        player.play();
      } catch { cancel(); }
    };
    if (ready.current && AppState.currentState === 'active') {
      try {
        if (player.isLoaded && !requested.current) {
          requested.current = request;
          if (cue === 'practice') void player.seekTo(0.835, 0, 0).then(begin, cancel);
          else begin();
        }
      } catch { cancel(); }
    }
    return cancel;
  }, [player, stop]);
}
