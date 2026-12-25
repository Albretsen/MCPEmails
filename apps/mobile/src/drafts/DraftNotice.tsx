import { useCallback } from 'react';
import { ResultToast } from '../attention/DecisionToast';
import { useDrafts } from './Provider';
import type { Ref } from './contract.ts';
import type { Notice } from './store.ts';
import { subjectOf } from './words.ts';

/** How a send or a discard ended. Success shows once. The rest stays until it is dismissed. */
export function DraftNotice({ open }: { open: (ref: Ref) => void }) {
  const { state: { notices: [notice] } } = useDrafts();
  return notice ? <Shown key={notice.id} notice={notice} open={open} /> : null;
}

function Shown({ notice: { id, subject, message, keep, ref }, open }: { notice: Notice; open: (ref: Ref) => void }) {
  const { store } = useDrafts();
  const dismiss = useCallback(() => store.dismiss(id), [store, id]);
  return <ResultToast title={subject === undefined ? undefined : subjectOf({ subject })} message={message} persistent={keep} dismiss={dismiss}
    open={ref && (() => open(ref))} />;
}
