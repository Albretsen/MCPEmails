import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

// One preloaded track keeps the flight and checkmark in sync even if JS is busy.
const arrival = require('./arrival.wav');

export function useSuccessSounds() {
  const player = useAudioPlayer(arrival, { downloadFirst: true, allowsExternalPlayback: false });
  const ready = useRef(false);
  const requested = useRef(false);

  const stop = useCallback(() => {
    requested.current = false;
    try {
      // Native audio may resume automatically on foreground. Keep this cue
      // muted until the next explicit sign-in, even if native pause raced us.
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

    const playback = player.addListener('playbackStatusUpdate', status => {
      if (status.didJustFinish || (status.playing && !requested.current)) stop();
    });
    return () => {
      mounted = false;
      ready.current = false;
      playback.remove();
      stop();
    };
  }, [player, stop]);

  return useCallback(() => {
    // Sound is optional. Never delay the sign-in sequence to wait for it.
    if (ready.current && AppState.currentState === 'active') {
      try {
        if (player.isLoaded && !requested.current) {
          requested.current = true;
          player.muted = false;
          player.play();
        }
      } catch {
        stop();
      }
    }
    return stop;
  }, [player, stop]);
}
