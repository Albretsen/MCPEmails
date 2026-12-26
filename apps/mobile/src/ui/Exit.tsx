import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useReducedMotion } from './Motion';

/** How long a sheet takes to leave. Shorter than the shield over what lay under it (ui/alerts.ts). */
export const exitTime = 200;

const Way = createContext<boolean | undefined>(undefined);
/** True on the way out: it moves, and takes no more touches. Undefined where nothing waits for that. */
export const useLeaving = () => useContext(Way);

/** What is taken out of here stays until it has moved out of sight. Whatever was tapped in it is done at once.
 * `cut`: nothing of it may be seen any more. */
export function Exit({ children, cut = false }: { children?: ReactNode; cut?: boolean }) {
  const reduced = useReducedMotion();
  const open = !!children;
  const last = useRef<ReactNode>(null);
  // Every opening is a new one: a sheet that was thrown out must not come back like that.
  const [state, set] = useState({ open: false, gone: true, count: 0 });
  let now = state;
  if (now.open !== open) set(now = { open, gone: !open && (reduced || AppState.currentState !== 'active'), count: now.count + (open ? 1 : 0) });
  const leaving = !now.open && !now.gone;
  useEffect(() => {
    if (!leaving) return;
    const end = () => set(now => now.open ? now : { ...now, gone: true });
    const timer = setTimeout(end, exitTime);
    // It names an email, and nothing of that is left when the app is.
    const listener = AppState.addEventListener('change', end);
    return () => { clearTimeout(timer); listener.remove(); };
  }, [leaving]);
  last.current = open ? children : leaving && !cut ? last.current : null;
  return last.current && <Way.Provider key={now.count} value={!open}>{last.current}</Way.Provider>;
}
