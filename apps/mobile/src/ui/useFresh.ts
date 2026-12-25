import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { AppState } from 'react-native';

/** Reads again when the screen comes into view and when the app returns to it. */
export function useFresh(read: () => void) {
  useFocusEffect(useCallback(() => {
    read();
    const listener = AppState.addEventListener('change', status => { if (status === 'active') read(); });
    return () => listener.remove();
  }, [read]));
}
