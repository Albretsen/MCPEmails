import { t } from '../i18n/index.ts';
import { useState } from 'react';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { typed } from '../approval/unsaved';
import { haptic } from '../ui/haptics';
import { undo } from '../ui/undo.ts';
import { leavingWords, settle } from './signingOut.ts';
import { Finish } from './Rows';

// What screens keep while somebody types: a request, a draft, the name an inbox sends with.
const unsaved = () => ['request/', 'draft/', 'sender/'].some(typed.holds);

/** Undo can't bring a session back, so signing out asks. The same question wherever it is offered.
 * `locked`: nothing can be sent for a locked account, so there is nothing to wait for. */
export function useSignOut(signOut: () => void, locked = false) {
  const [state, set] = useState<'asking' | 'leaving'>();
  async function leave() {
    set('leaving');
    if (locked || await settle(undo)) signOut();
    set(undefined);
  }
  return {
    busy: state === 'leaving',
    ask() { haptic.warning(); set('asking'); },
    question: state === 'asking' && <DecisionPrompt destructive title={t('Sign out?')} details={leavingWords(unsaved())}
      action={t('Sign out')} confirm={() => void leave()} cancel={() => set(undefined)} />,
  };
}

/** The last row of a page. */
export function SignOut({ signOut }: { signOut: () => void }) {
  const { ask, busy, question } = useSignOut(signOut);
  return <>
    <Finish id="sign-out" label={t('Sign out')} action={ask} busy={busy} danger />
    {question}
  </>;
}
