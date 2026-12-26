import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** The time, for what counts down on screen. Checked again every `ms` and at once on a return to the app. */
export function useNow(ms = 20_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => { if (AppState.currentState !== 'background') setNow(Date.now()); };
    const timer = setInterval(tick, ms);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') tick(); });
    return () => { clearInterval(timer); listener.remove(); };
  }, [ms]);
  return now;
}
