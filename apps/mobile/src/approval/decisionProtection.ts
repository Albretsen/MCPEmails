/** Whether the phone has to know who decides. A request that was opened from a notification always asks, whatever the
 * preference says. Everything else that used to ask first can be undone instead. */
export const mustVerify = ({ verifyDecisions, fromNotification }: { verifyDecisions: boolean; fromNotification: boolean }) =>
  verifyDecisions || fromNotification;
