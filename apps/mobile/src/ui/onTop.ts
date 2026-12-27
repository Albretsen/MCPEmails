import { NavigationContext } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/** Whether the page this is on is the one people see, also counting the pages around it. Always, outside the pages. */
export function useOnTop() {
  const page = useContext(NavigationContext);
  const subscribe = useCallback((notify: () => void) => {
    if (!page) return () => {};
    const ends = [page.addListener('focus', notify), page.addListener('blur', notify)];
    return () => ends.forEach(end => end());
  }, [page]);
  return useSyncExternalStore(subscribe, () => !page || page.isFocused());
}

/** VoiceOver says `text` once, as soon as its page is the one on screen: a tab is there before it is opened.
 * Android does this by itself for a text that is marked as live. */
export function useSaid(text?: string | null | false) {
  const shown = useOnTop();
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (!text) { said.current = null; return; }
    if (!shown || said.current === text || Platform.OS !== 'ios') return;
    said.current = text;
    AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
  }, [text, shown]);
}
