import { useIsFocused } from '@react-navigation/native';
import { useLayoutEffect, useState } from 'react';
import { showPullRefresh } from './feedState';

// The dashboard also refreshes after setup and browser actions. Driving
// UIRefreshControl from that shared state moves the underlying iOS scroll
// view even while another screen is covering it.
export function usePullRefresh(refresh: () => void, refreshing: boolean) {
  const focused = useIsFocused();
  const [pulled, setPulled] = useState(false);
  const visible = showPullRefresh(focused, pulled, refreshing);
  useLayoutEffect(() => {
    if (pulled && !visible) setPulled(false);
  }, [pulled, visible]);
  return {
    refreshing: visible,
    onRefresh() {
      if (!focused) return;
      setPulled(true);
      refresh();
    },
  };
}
