import { useCallback } from 'react';
import { ResultToast } from '../attention/DecisionToast';
import { useDrafts } from './Provider';
import type { Notice } from './store.ts';
import { subjectOf } from './words.ts';

/** How a send or a discard ended. Success shows once. The rest stays until it is dismissed. */
export function DraftNotice() {
  const { state: { notices: [notice] } } = useDrafts();
  return notice ? <Shown key={notice.id} notice={notice} /> : null;
}

function Shown({ notice: { id, subject, message, keep } }: { notice: Notice }) {
  const { store } = useDrafts();
  const dismiss = useCallback(() => store.dismiss(id), [store, id]);
  return <ResultToast title={subject === undefined ? undefined : subjectOf({ subject })} message={message} persistent={keep} dismiss={dismiss} />;
}
