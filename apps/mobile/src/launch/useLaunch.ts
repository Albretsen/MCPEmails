import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { TabRoutes } from '../navigation/tabs';
import { badgeCount } from '../notifications/badge';
import type { AppData, AttentionItem } from '../settings/contract';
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

function show(data: AppData) {
  // Neither is ever worth an error.
  try {
    const value = widgetValue(data, shared?.hasPreviewKey?.() ?? false);
    const key = JSON.stringify({ ...value, at: 0 });
    if (key !== widget) shared?.setWidget?.(JSON.stringify(value));
    widget = key;
    const items = shortcuts(badgeCount(data));
    if (JSON.stringify(items) !== menu) native?.set?.(items);
    menu = JSON.stringify(items);
  } catch { /* Keep the app usable. */ }
}

/** Nobody is signed in: the widget says so, and the icon has no menu. */
export function clearLaunch() {
  widget = menu = undefined;
  try { shared?.setWidget?.(null); native?.set?.([]); } catch { /* As above. */ }
}

/** Keeps the widget and the menu of the app icon up to date. `fresh` is as for useApprovalPush. */
export function useLaunch(fresh?: AppData) {
  const latest = useRef<AppData>(undefined);
  useEffect(() => {
    if (!fresh) return;
    latest.current = fresh;
    show(fresh);
  }, [fresh]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      // Said once more when the app closes: Settings may have changed whether subjects are shown,
      // and a notification the number. After that, only the next read knows better than those.
      const known = latest.current;
      latest.current = widget = undefined;
      if (state !== 'active' && known) show(known);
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
