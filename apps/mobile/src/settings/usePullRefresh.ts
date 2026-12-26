import { useIsFocused } from '@react-navigation/native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isOutOfReach } from '../ui/offline.ts';
import { notChecked, showPullRefresh } from './feedState';

/** A pull spins this long before the app finds out whether there is a connection at all. A slow answer has its time. */
const patience = 2500;

// The dashboard also refreshes after setup and browser actions. Driving
// UIRefreshControl from that shared state moves the underlying iOS scroll
// view even while another screen is covering it.
/** What the app looks up by itself stays silent. Somebody who pulls gets an answer, also when there is none: a card.
 * `failed`: the last answer didn't come. */
export function usePullRefresh(refresh: () => void, refreshing: boolean, failed: boolean) {
  const focused = useIsFocused();
  // `over`: given up, though the page is still being read.
  const [pull, setPull] = useState<'none' | 'running' | 'over'>('none');
  const visible = showPullRefresh(focused, pull === 'running', refreshing);
  const putAway = useRef<() => void>(undefined);
  const hush = () => { putAway.current?.(); putAway.current = undefined; };
  useLayoutEffect(() => {
    if (pull !== 'running' || visible) return;
    setPull('none');
    if (focused && failed) putAway.current = notChecked();
  }, [pull, visible]);
  useEffect(() => {
    if (!visible) return;
    let current = true;
    const timer = setTimeout(() => void isOutOfReach().then(out => {
      if (!out || !current) return;
      setPull('over');
      putAway.current = notChecked();
    }), patience);
    return () => { current = false; clearTimeout(timer); };
  }, [visible]);
  // It went on by itself, and the page is up to date after all.
  const settled = !failed && !refreshing;
  useEffect(() => { if (settled) hush(); }, [settled]);
  useEffect(() => hush, []);
  return {
    refreshing: visible,
    failed: failed || pull === 'over',
    onRefresh() {
      if (!focused) return;
      hush();
      refresh();
      setPull('running');
    },
  };
}
