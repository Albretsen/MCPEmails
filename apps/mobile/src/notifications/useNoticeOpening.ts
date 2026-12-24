import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState } from 'react';
import type { AppData } from '../settings/contract';
import type { PreferencePage } from '../settings/presentation';
import { noticeOpener } from './notices';
import { type heldTaps, otherWorkspace } from '../settings/workspace';

// Separate from approval taps: no review cover and no decision ever involved.
const native = requireOptionalNativeModule<{
  takeNoticeAsync?(): Promise<unknown>;
  addListener?(event: 'noticeReady', handler: () => void): { remove(): void };
}>('ReviewResponse');

export function useNoticeOpening(data: AppData | undefined, open: (page: PreferencePage) => void,
  { taps, choose }: { taps: ReturnType<typeof heldTaps>; choose: (id: string) => void }) {
  const latest = useRef({ data, open, choose });
  latest.current = { data, open, choose };
  const [flush] = useState(() => noticeOpener(() => taps.take('notice', () => native!.takeNoticeAsync!()),
    page => latest.current.open(page), undefined, (input, data) => {
      const workspace = otherWorkspace(input, data);
      if (!workspace) return false;
      taps.keep('notice', input);
      latest.current.choose(workspace);
      return true;
    }));
  const scope = data && data.user.id + data.workspaceId;
  useEffect(() => {
    if (!native?.takeNoticeAsync || !scope) return;
    const check = () => { void flush(() => latest.current.data); };
    check();
    const listener = native.addListener?.('noticeReady', check);
    return () => listener?.remove();
  }, [scope, flush]);
}
