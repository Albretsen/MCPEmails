import { useIsFocused } from '@react-navigation/native';
import { useEffect } from 'react';
import { AppState } from 'react-native';

/** For a page that doesn't look again by itself while it is `behind`. Only while it is in front. */
export function useRetry(behind: boolean, retry: () => void) {
  const focused = useIsFocused();
  useEffect(() => {
    if (!behind || !focused) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') retry(); }, 5000);
    return () => clearInterval(timer);
  }, [behind, focused, retry]);
}
