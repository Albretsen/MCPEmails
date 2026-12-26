import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { TabRoutes } from '../navigation/tabs';
import { badgeCount } from '../notifications/badge';
import type { AppData, AttentionItem } from '../settings/contract';
import { outside } from '../settings/decisions';
import { pressedRequest, readPress, shortcuts } from './shortcuts';
import { widgetValue } from './widget';

const shared = requireOptionalNativeModule<{ hasPreviewKey?(): boolean; setWidget?(json: string | null): void }>('SharedState');
const native = requireOptionalNativeModule<{
  set?(items: ReturnType<typeof shortcuts>): void;
  take?(): unknown;
  addListener?(event: 'pressed', handler: () => void): { remove(): void };
}>('Shortcuts');

// What was last left there, to say it once.
let widget: string | undefined;
let menu: string | undefined;

outside.subscribe(({ waiting }) => {
  // Neither is ever worth an error.
  try {
    const value = widgetValue(waiting, shared?.hasPreviewKey?.() ?? false);
    const key = JSON.stringify({ ...value, at: 0 });
    if (key !== widget) shared?.setWidget?.(JSON.stringify(value));
    widget = key;
    const items = shortcuts(badgeCount(waiting));
    if (JSON.stringify(items) !== menu) native?.set?.(items);
    menu = JSON.stringify(items);
  } catch { /* Keep the app usable. */ }
});

/** Nobody is signed in: the widget says so, and the icon has no menu. */
export function clearLaunch() {
  outside.clear();
  widget = menu = undefined;
  try { shared?.setWidget?.(null); native?.set?.([]); } catch { /* As above. */ }
}

/** Keeps what is outside the app up to date. `known`: what the server has just said, while the app is in front. */
export function useLaunch(known: Parameters<typeof outside.know>[0]) {
  useEffect(() => {
    outside.know(known);
    return () => outside.know();
  }, [known]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      // Said once more when the app closes: Settings may have changed whether subjects are shown, and a notification the
      // number. After that, only the next read knows better than those, or the answer about a decision.
      widget = undefined;
      if (state !== 'active') outside.again();
      outside.know();
    });
    return () => subscription.remove();
  }, []);
}

/** Goes where a press on the widget or in the icon's menu leads. It waits for `data`: behind the sign-in and the app lock. */
export function usePress(data: AppData | undefined, open: (tab: keyof TabRoutes, item?: AttentionItem) => void) {
  const latest = useRef({ data, open });
  latest.current = { data, open };
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const { data, open } = latest.current;
      const press = data && readPress(native?.take?.());
      if (press) open(press.tab, pressedRequest(press, data));
    };
    check();
    const listener = native?.addListener?.('pressed', check);
    return () => listener?.remove();
  }, [ready]);
}
