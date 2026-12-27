import type { Draft } from '../approval/fixture.ts';
import { t } from '../i18n/index.ts';
import { copyFields } from '../ui/receipt.ts';
import { undo } from '../ui/undo.ts';

export type Decision = 'approved' | 'rejected';

/** The one practice request, before and after sign-in. It has no id and no inbox of anybody's, so no answer to it can reach the server. */
export const practiceDraft: Draft = {
  title: t('Friday’s design review'),
  summary: t('Hi Maya,\n\nFriday at 10 works for me. See you then!\n\nAlex'),
  mailbox: 'alex@example.com', recipient: 'maya@example.com', cc: '', bcc: '', scheduled: null, attachments: [],
};

/** Only the focused, undecided practice screen can respond. The result replaces it immediately. */
export function practiceAnswer() {
  let answered = false;
  return (decision: Decision, focused: boolean, decide: (answer: Decision) => void,
    haptic: { success(): void; press(): void }, play?: (cue: 'practice') => void) => {
    if (answered || !focused) return;
    answered = true;
    if (decision === 'approved') {
      haptic.success();
      play?.('practice');
    } else haptic.press();
    decide(decision);
  };
}

/** Said on the page the answer leads to. */
export const practiceReceipt = (decision: Decision) => decision === 'approved'
  ? t('Approved. This was practice, so no email was sent.') : t('Rejected. This was practice, so no email was sent.');

let card = 0;
/** The card of a real decision, with nothing behind it. It leaves with the page the answer leads to: over real
 * requests it would look like one of them. */
export const practiceCard = {
  show(decision: Decision, again: () => void) {
    card = undo.offer({
      receipt: () => [copyFields(practiceDraft)], title: practiceDraft.title, message: decision === 'approved' ? t('Approved') : t('Rejected'),
      commit: async () => {}, undo: again,
    });
  },
  leave() { undo.dismiss(card); },
};
