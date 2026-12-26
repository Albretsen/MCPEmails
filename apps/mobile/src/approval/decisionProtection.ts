/** Whether the phone has to know who decides. A request that was opened from a notification always asks, whatever the
 * preference says. Everything else that used to ask first can be undone instead. */
export const mustVerify = ({ verifyDecisions, fromNotification }: { verifyDecisions: boolean; fromNotification: boolean }) =>
  verifyDecisions || fromNotification;

/** What Undo can't help with, so Approve asks about it first: the email isn't the one that somebody was reading, or later
 * ones go out without a request. One question for both. Reject never asks. */
export const asksFirst = (decision: 'approved' | 'rejected', { unseen, always }: { unseen: boolean; always: boolean }) =>
  decision === 'approved' && (unseen || always);
