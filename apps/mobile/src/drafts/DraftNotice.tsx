import { useEffect, useLayoutEffect, useRef } from 'react';
import { undo } from '../ui/undo.ts';
import { useDrafts } from './Provider';
import type { Ref } from './contract.ts';
import { subjectOf } from './words.ts';

/** Hands how a send or a discard ended to the card at the bottom. Success shows once. The rest stays until it is dismissed. */
export function DraftNotice({ open }: { open: (ref: Ref) => void }) {
  const { store, state: { notices } } = useDrafts();
  const latest = useRef(open);
  useLayoutEffect(() => { latest.current = open; });
  useEffect(() => {
    for (const { id, subject, message, keep, ref } of notices) {
      undo.tell({ title: subject === undefined ? undefined : subjectOf({ subject }), message, failed: keep, open: ref && (() => latest.current(ref)) });
      store.dismiss(id);
    }
  }, [store, notices]);
  return null;
}
