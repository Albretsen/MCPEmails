import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import type { AppData } from '../settings/contract';
import type { PreferencePage } from '../settings/presentation';
import { noticeOpener } from './notices';

// Separate from approval taps: no review cover and no decision ever involved.
const native = requireOptionalNativeModule<{
  takeNoticeAsync?(): Promise<unknown>;
  addListener?(event: 'noticeReady', handler: () => void): { remove(): void };
}>('ReviewResponse');

export function useNoticeOpening(data: AppData | undefined, open: (page: PreferencePage) => void) {
  const latest = useRef({ data, open });
  latest.current = { data, open };
  const [flush] = useState(() => noticeOpener(() => native!.takeNoticeAsync!(), page => latest.current.open(page)));
  const scope = data && data.user.id + data.workspaceId;
  useEffect(() => {
    if (!native?.takeNoticeAsync || !scope) return;
    const check = () => { void flush(() => latest.current.data); };
    check();
    const listener = native.addListener?.('noticeReady', check);
    return () => listener?.remove();
  }, [scope, flush]);
}
