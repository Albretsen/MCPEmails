import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import type { Memory } from '../approval/memory.ts';
import { approvalLabel } from '../approval/ReviewControls';
import { useVerification } from '../approval/useVerification';
import type { Access } from '../auth/Account';
import { t } from '../i18n/index.ts';
import { createOutside } from '../launch/outside.ts';
import { changes } from '../activity/changes.ts';
import { recordStep } from '../journey/events';
import { rating, testing } from '../rating/rating';
import { disconnected } from '../ui/connection';
import { haptic } from '../ui/haptics';
import { reading, times, undo } from '../ui/undo.ts';
import { reviewDraft, type DraftCheck } from './approval';
import { removals } from './allowed.ts';
import { approvable, eligible, selectionKey, type Decision } from './batch';
import type { AppData, AttentionItem } from './contract';
import { createDecisions, type Order, type Target } from './decisionQueue.ts';
import { finish } from './extraTime';

/** `opened`: decided on its own page, which has shown everything about it and has asked for Face ID where that is needed.
 * `check`: the comparison with the inbox that page started. An approval waits for it, the person doesn't. */
type How = Pick<Order, 'choice' | 'then'> & { opened?: true; check?: Promise<DraftCheck | undefined> };

/** Approves or rejects requests from anywhere: the request itself, a swipe, the hold menu or a selection.
 * They leave the list at once, the card at the bottom offers Undo, and the server is told when that has passed.
 * False: the person cancelled the Face ID check, or it can't be decided here. The row goes back. */
export type Decide = (items: AttentionItem[], action: Decision, how?: How) => Promise<boolean>;

export const Decisions = createContext<Decide | null>(null);

export function useDecide(): Decide {
  const decide = useContext(Decisions);
  if (!decide) throw new Error('Decisions is required.');
  return decide;
}

export const decisions = createDecisions({
  undo, disconnected,
  agreed({ action, noDelivery, choice, live }, { shown, empty }) {
    if (live) recordStep('review');
    if (action === 'reject') rating.pass();
    else if (!noDelivery || testing) rating.approved(empty);
    if (choice) rating.pass();
    // Only with the card it belongs to. Without one nobody would know what it is about.
    if (action === 'approve' && shown) haptic.success();
  },
  trouble() { haptic.error(); rating.hold(); },
});
/** Whoever shows something of the account while the app is closed listens to this: useLaunch.ts and useApprovalPush.ts. */
export const outside = createOutside(decisions);

/** Signed out, or a sample was closed. Nothing that was done there is said any more, and nothing the server was never
 * told of still looks done to whoever signs in next. */
export function forgetDone() {
  decisions.clear();
  undo.clear();
  changes.clear();
  removals.clear();
}

/** Undo stays as long as this person needs to read it and get there. */
async function setReading() {
  const [reader, recommended] = await Promise.all([
    AccessibilityInfo.isScreenReaderEnabled().catch(() => false),
    Platform.OS === 'android' ? AccessibilityInfo.getRecommendedTimeoutMillis(times.open).catch(() => 0) : 0,
  ]);
  undo.setReading(Math.max(reader ? reading : 0, recommended > times.open ? recommended : 0));
}
void setReading();
AccessibilityInfo.addEventListener('screenReaderChanged', () => void setReading());
// Not in a screen: what was just done has to be told whichever page is open, or none.
AppState.addEventListener('change', state => {
  if (state === 'active') {
    decisions.wake();
    void setReading();
  } else if (state === 'background' && undo.busy()) finish(undo.flush());
});

type Signed = Pick<Order, 'arrived'> & {
  request: Access['request']; data?: AppData; verifyDecisions: boolean;
  /** What was typed in requests and isn't saved yet. */
  typed: Memory | undefined;
  /** A real account, not a sample. */
  live: boolean;
  /** Opens the request that came back, or what became of the email. */
  open: (target: Target) => void;
  refresh: () => void;
};

/** For the signed-in app. What it gives goes into `Decisions`. */
export function useDecisions(signed: Signed): Decide {
  // One check for all of them: a second tap waits for the first one's Face ID.
  const { verify } = useVerification({ id: 'decisions', revision: 0, simulation: false });
  const now = useRef({ ...signed, verify });
  useLayoutEffect(() => { now.current = { ...signed, verify }; });
  const { request, data } = signed;
  const userId = data?.user.id, workspaceId = data?.workspaceId;
  useEffect(() => userId && workspaceId ? decisions.attach({
    owner: { request, userId, workspaceId },
    open: target => now.current.open(target), refresh: () => now.current.refresh(),
  }) : undefined, [request, userId, workspaceId]);

  const [decide] = useState((): Decide => async (items, action, { opened, ...how } = {}) => {
    const approve = action === 'approve';
    // Exactly what was on screen, as long as it still waits like that and this person can decide it.
    function current() {
      const { data } = now.current;
      const waiting = new Set(data ? eligible(data).map(selectionKey) : []);
      return items.filter(item => waiting.has(selectionKey(item)));
    }
    const waiting = current();
    const { data } = now.current;
    const chosen = data && approve && !opened ? approvable(waiting, data, now.current.typed) : waiting;
    if (!chosen.length) {
      // It says there what has to be looked at first.
      if (items.length === 1 && waiting.length) now.current.open({ item: items[0] });
      return false;
    }
    function run() {
      const { request, data, live } = now.current;
      const left = new Set(current().map(selectionKey));
      return !!data && decisions.decide({ ...how, live, action, noDelivery: data.noDelivery === true, arrived: now.current.arrived,
        owner: { request, userId: data.user.id, workspaceId: data.workspaceId }, items: chosen.filter(item => left.has(selectionKey(item))) }, data.mailboxes);
    }
    if (opened || !now.current.verifyDecisions) return run();
    let done = false;
    const count = chosen.length;
    await now.current.verify(count > 1 ? approve ? t('Approve {count}', { count }) : t('Reject {count}', { count })
      : approve ? approvalLabel(reviewDraft(chosen[0].draft!, ''), now.current.data?.noDelivery) : t('Reject'), async () => done = run());
    return done;
  });
  return decide;
}
