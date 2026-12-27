import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { tomorrowAtNine } from '../approval/scheduleUtils';
import { useVerification } from '../approval/useVerification';
import { moment } from '../i18n/dates.ts';
import { mailScope } from '../ui/receipt';
import { t } from '../i18n/index.ts';
import type { ActivityCommand, ActivityEntry, AppData } from '../settings/contract';
import { activityEntry, canFinishRecovery, offers } from '../settings/recovery';
import { Exit } from '../ui/Exit';
import type { RowAction } from '../ui/RowActions';
import { titleAndReason, undo } from '../ui/undo.ts';
import { after, changes, sameTime } from './changes.ts';
import { SendTime } from './SendTime';
import { needsTime, subjectOf } from './timeline.ts';

export type Manage = {
  data: AppData; verifyDecisions: boolean;
  /** Tells the server, also when this page is closed by then. True once the account shows that it happened, undefined
   * when nobody answered. */
  act: (command: ActivityCommand) => Promise<boolean | undefined>;
  /** Opens the email from a card, or the request that waits for it. */
  follow: (entry: ActivityEntry) => void;
};
type Operation = ActivityCommand['action'];
export type Offered = RowAction & { operation: Operation; /** Under a swiped row, where the label is too long. */ short?: string };

const again = { ios: 'arrow.clockwise', android: 'refresh' } as const;
const faces: Record<Operation, Pick<Offered, 'label' | 'short' | 'icon' | 'kind'>> = {
  renew: { label: t('Ask for approval again'), short: t('Ask again'), icon: again, kind: 'main' },
  retry: { label: t('Try again'), icon: again, kind: 'main' },
  reschedule: { label: t('Change time'), icon: { ios: 'calendar', android: 'calendar_today' } },
  cancel: { label: t('Cancel send'), icon: { ios: 'calendar.badge.minus', android: 'event_busy' }, kind: 'destructive' },
};
/** What the card says: at once, when it wasn't possible any more, and when nobody answered. */
function words({ action, sendAt }: ActivityCommand) {
  switch (action) {
    case 'cancel': return [t('Send canceled'), t('Couldn’t cancel the send. Open it to see where it is now.'),
      t('Couldn’t cancel the send. Check your connection and try again.')];
    case 'reschedule': return [t('Scheduled for {time}', { time: moment(sendAt!, new Date(), true) }), t('Couldn’t change the time. Open it to see when it goes out.'),
      t('Couldn’t change the time. Check your connection and try again.')];
    case 'retry': return [t('Queued'), t('Couldn’t try again. Open it to see where it is now.'),
      t('Couldn’t send it. Check your connection and try again.')];
    case 'renew': return [t('Waiting for approval again'), t('Couldn’t ask for approval. Try again, or ask your assistant to write the email again.'),
      t('Couldn’t ask for approval. Check your connection and try again.')];
  }
}

/** What can be done to an email in Activity, from its page (`own`) and from its row. Nobody waits for it: the email looks
 * at once as it will, and the card at the bottom takes it back. `sheet` belongs on the page. */
export function useManage(props: Manage, own = false): { actions: (entry: ActivityEntry) => Offered[]; sheet: ReactNode; error: string | null } {
  const { data } = props;
  const here = useRef(false);
  useFocusEffect(useCallback(() => { here.current = own; return () => { here.current = false; }; }, [own]));
  const { verify, error } = useVerification({ id: 'activity', revision: 0, simulation: false },
    t('This email just changed. Look at it again first.'));
  const latest = useRef({ ...props, verify });
  useLayoutEffect(() => { latest.current = { ...props, verify }; });
  const [timing, setTiming] = useState<{ entry: ActivityEntry; operation: 'renew' | 'reschedule' }>();
  /** The card of a time chosen a moment ago. Its Undo doesn't run out while another one is chosen in its place. */
  const held = useRef<number>(undefined);
  const release = useCallback(() => {
    if (held.current !== undefined) undo.hold(held.current, false);
    held.current = undefined;
  }, []);
  useEffect(() => release, [release]);
  const close = useCallback(() => { setTiming(undefined); release(); }, [release]);

  /** False: it didn't happen, and nothing on the screen moves. */
  const start = useCallback(async (entry: ActivityEntry, action: Operation, sendAt?: string) => {
    const { id, mailboxId, version, createdAt } = entry;
    const command: ActivityCommand = { action, id, mailboxId, version, createdAt, ...(sendAt ? { sendAt } : {}) };
    const before = latest.current;
    function apply() {
      const { data, act, follow } = latest.current;
      if (!canFinishRecovery(before.data, data, command)) return false;
      // Two things about the same email: the last one counts, unless the server is already being told of the first.
      const made = changes.of(entry);
      if (made && (made.card === undefined || !undo.undo(made.card))) return false;
      const was = made?.was ?? entry;
      const change = after(command);
      const mail = { scope: mailScope(data.user.id, data.workspaceId), receipt: () => [{
        subject: subjectOf(entry), to: entry.recipients.join(', '), cc: entry.cc?.join(', '), bcc: entry.bcc?.join(', '),
        body: entry.body, files: entry.attachmentNames,
      }] };
      const [now, refused, unanswered] = words(command);
      // Back at the time it had before the first one: taking that back was all there is to do.
      if (made && sameTime(was, command)) {
        undo.tell({ ...mail, title: subjectOf(entry), message: now, about: id });
        return true;
      }
      const open = () => follow(entry);
      const card = undo.offer({ ...mail, title: subjectOf(entry), message: now, about: id, undo: () => changes.drop(entry), commit: async () => {
        changes.set(was, change);
        const done = await act(command);
        changes.drop(entry);
        if (done) return { message: now, open: action === 'renew' ? open : undefined };
        const message = done === false ? refused : unanswered;
        if (!here.current) return { message, failed: true, open };
        // The page itself shows where the email is now.
        return { message: message === refused && action !== 'renew' ? titleAndReason(refused)[0] : message, failed: true };
      } });
      changes.set(was, change, card);
      // Asking again sends nothing, so there is nothing to take back. A send that is about to leave can't wait for a card.
      const leaving = entry.status === 'scheduled' && !!entry.sendAt && Date.parse(entry.sendAt) < Date.now() + 60_000;
      if (action === 'renew' || leaving) void undo.flush();
      return true;
    }
    if (action === 'renew' || before.data.noDelivery || !before.verifyDecisions) return apply();
    let done = false;
    // The sheet with the time has to be gone before the phone asks who it is.
    await before.verify(faces[action].label, async () => done = apply(), true, action === 'reschedule');
    return done;
  }, []);

  const actions = useMemo(() => (entry: ActivityEntry) => offers(data, entry).map((operation): Offered => ({
    ...faces[operation], id: operation, operation,
    press: () => {
      if (operation !== 'reschedule' && !(operation === 'renew' && needsTime(entry))) return start(entry, operation);
      release();
      held.current = changes.of(entry)?.card;
      if (held.current !== undefined) undo.hold(held.current, true);
      setTiming({ entry, operation });
    },
  })), [data, release, start]);

  const { entry, operation } = timing ?? {};
  const known = entry && activityEntry(data, entry);
  const ahead = entry?.sendAt && Date.parse(entry.sendAt) > Date.now();
  return { actions, error, sheet: <Exit>{entry && operation && <SendTime key={entry.id + entry.version} close={close} action={faces[operation].label}
    email={{ subject: subjectOf(entry), detail: entry.recipients.length ? t('To') + ' ' + entry.recipients.join(', ') : undefined }}
    text={operation === 'renew' ? t('The send time has passed, so choose a new one. Nothing is sent until the email is approved.') : undefined}
    value={ahead ? new Date(entry.sendAt!).toISOString() : tomorrowAtNine()} original={entry.sendAt}
    gone={known?.version !== entry.version || !offers(data, known).includes(operation)}
    choose={sendAt => { setTiming(undefined); void start(entry, operation, sendAt).finally(release); }} />}</Exit> };
}
