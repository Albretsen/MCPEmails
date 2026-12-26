import { t } from '../i18n/index.ts';
import { rating, testing } from '../rating/rating';
import type { approvalOpening } from '../notifications/opening';
import { initialRead } from './initialRead';
import { decisionForeground } from '../approval/foreground';
import { AccountAccessLost, hasStatus } from '../auth/accountTransport';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { subscribe } from '../auth/events';
import type { Access } from '../auth/Account';
import { AppState } from 'react-native';
import { undo } from '../ui/undo.ts';
import { createSettingsClient } from './client';
import { canAct, confirmed } from './approval';
import { groups, settle, type BatchChange, type Outcome, type Results, type Settled } from './batch';
import { canRecover, canFinishRecovery, recovered } from './recovery';
import type { AppData, ApprovalChange, RecoveryCommand } from './contract';
import { afterwards, createNotificationWriter, type Interrupted, type PendingNotifications } from './notificationWriter';
import { createRuleWriter } from './ruleWriter';
import { samePreferences, type PendingRule, type Selection, type Update } from './presentation';

type Request = Access['request'];

/** The switch has gone back by itself. */
const notSaved = () => undo.tell({ message: t('Couldn’t save the change. Check your connection and try again.'), failed: true });

// One in-flight read, superseded by saves and
// invalidated immediately when the app leaves the foreground.
export function useSettings(request: Request, onResume: (value: AppData, signal: AbortSignal) => Promise<void>, opening?: ReturnType<typeof approvalOpening>,
  /** Shown as after any return to the app: nothing can be changed until it is read again. */
  before?: AppData) {
  const client = useMemo(() => createSettingsClient(request), [request]);
  const [data, setData] = useState(before);
  const [revalidating, setRevalidating] = useState(!!before);
  const needsRefresh = useRef(!!before);
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingNotifications, displayNotifications] = useState<PendingNotifications>();
  const [pendingRule, displayRule] = useState<PendingRule>();
  const [refreshing, setRefreshing] = useState(false);
  const current = useRef(before);
  const active = useRef(false);
  const startup = useRef<ReturnType<typeof initialRead> | null>(null);
  const announced = useRef(false);
  const checkAlert = useRef<symbol | undefined>(undefined);
  const resumed = useRef<AbortController | null>(null);
  const pending = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failures = useRef(0);
  // The server's answer to the last approval change, when it refused it.
  const refusal = useRef<{ status: number; reason?: string } | undefined>(undefined);
  const connected = useRef(false);
  const dirty = useRef(false);
  const writing = useRef(false);

  const run = useCallback(async function sync(
    write?: ApprovalChange | RecoveryCommand | (BatchChange & { sent: () => void; report: (results: Results) => void }) | { id: string; update: Update },
    manual = false,
    focused?: () => boolean,
  ): Promise<boolean> {
    if (write && 'action' in write && write.action !== 'edit' && write.action !== 'reconnect') {
      // Face ID can leave the JS event cache inactive. Read UIKit again at the
      // write boundary and re-check focus, session and revision after the await.
      const session = resumed.current;
      const before = current.current;
      if (!before || !session || !focused) return false;
      const valid = () => !session.signal.aborted && session === resumed.current && focused();
      if (!await decisionForeground(valid) || !valid() || !current.current || failures.current) return false;
      // The server judges each item of a batch. Here only the account must be the same.
      if ('items' in write ? !current.current.canWrite || current.current.workspaceId !== before.workspaceId ||
          current.current.user.id !== before.user.id
        : 'version' in write ? !canFinishRecovery(before, current.current, write)
        : !canAct(current.current, write)) return false;
    } else if (write && AppState.currentState !== 'active') return false;
    if (!active.current || writing.current || (write && needsRefresh.current)) return false;
    clearTimeout(timer.current);
    dirty.current = false;
    const checkAfterRead = checkAlert.current;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const timeout = setTimeout(() => {
      controller.abort();
      // A transport that ignores cancellation must not trap the launch cover.
      if (!write && pending.current === controller && !current.current) {
        setRefreshing(false);
        setStale(true);
      }
    }, write ? 35000 * ('items' in write ? groups(write).length : 1) : 12000);
    writing.current = !!write;
    setSaving(!!write);
    setRefreshing(manual);

    try {
      if (write && 'items' in write) write.sent();
      const value = write && 'items' in write ? await client.decideAll({ action: write.action, items: write.items }, write.report, signal)
        : write && 'action' in write ? 'version' in write
        ? await client.recover(write, signal) : await client.changeApproval(write, signal)
        : write ? 'policy' in write.update
        ? await client.setPolicy(write.id, write.update.policy, write.update.expectedPolicy, signal)
        : await client.setNotifications(write.id, write.update.notifications, signal)
        : await client.load(signal);
      if (signal.aborted || pending.current !== controller) return false;
      if (JSON.stringify(current.current) !== JSON.stringify(value)) {
        current.current = value;
        setData(value);
      }
      needsRefresh.current = false;
      setRevalidating(false);
      failures.current = 0;
      setStale(false);
      if (!write) {
        // Resolve a tap only against the read started for this notification.
        if (checkAfterRead && checkAfterRead === checkAlert.current && resumed.current && !resumed.current.signal.aborted) {
          checkAlert.current = undefined;
          void onResume(value, resumed.current.signal);
        }
        return true;
      }
      if ('items' in write) return true;
      if ('action' in write) return 'version' in write ? recovered(value, write) : confirmed(value, write);
      const box = value.mailboxes.find(item => item.id === write.id);
      return !!box && ('policy' in write.update ? box.policy === write.update.policy
        : samePreferences(box.notifications, write.update.notifications));
    } catch (error) {
      if (pending.current === controller) {
        if (checkAfterRead && checkAfterRead === checkAlert.current) opening?.fail();
        if (error instanceof AccountAccessLost) {
          resumed.current?.abort();
          current.current = undefined;
          setData(undefined);
        } else if (write && 'items' in write) {
          // Some of these may have gone through. Block other changes until
          // decideAll has read what is still waiting.
          needsRefresh.current = true;
          setRevalidating(true);
          return false;
        }
        if (write && 'action' in write && write.action === 'edit' && hasStatus(error)) refusal.current = error;
        rating.hold();
        // The server turned a renewal down, so the connection works. Read the account
        // again at once. The screen says itself what failed.
        if (write && 'action' in write && write.action === 'renew' && hasStatus(error)) dirty.current = true;
        else {
          setStale(true);
          failures.current += 1;
        }
      }
      return false;
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        writing.current = false;
        setSaving(false);
        setRefreshing(false);
        const delay = Math.max(connected.current && !failures.current ? 30000 : 1500, failures.current
          ? Math.min(30000, 2500 * 2 ** Math.min(4, failures.current)) : 0);
        if (active.current) timer.current = setTimeout(() => void sync(), dirty.current && !failures.current ? 0 : delay);
      }
    }
  }, [client, onResume, opening]);

  const notifications = useMemo(() => createNotificationWriter(
    () => active.current && !needsRefresh.current && !failures.current ? current.current : undefined,
    (id, next) => run({ id, update: { notifications: next } }),
    displayNotifications,
    () => {
      if (active.current && AppState.currentState === 'active') {
        notSaved();
        void run();
      }
    },
  ), [run]);

  const rules = useMemo(() => createRuleWriter(
    () => active.current && !needsRefresh.current && !failures.current ? current.current : undefined,
    (id, update) => run({ id, update }),
    displayRule,
    () => {
      if (active.current && AppState.currentState === 'active') {
        notSaved();
        void run();
      }
    },
  ), [run]);

  useEffect(() => {
    let disconnect: (() => void) | undefined;
    let interrupted: Interrupted = new Map();
    let interruptedRule: ReturnType<typeof rules.cancel>;
    const probe = initialRead(decisionForeground, resume, () => setStale(true));
    startup.current = probe;
    function invalidate() {
      if (!active.current) return;
      if (pending.current) dirty.current = true;
      else void run();
    }
    function stop() {
      announced.current = false;
      opening?.clear();
      probe.cancel();
      disconnect?.();
      disconnect = undefined;
      connected.current = false;
      active.current = false;
      interruptedRule = rules.cancel() ?? interruptedRule;
      interrupted = new Map([...interrupted, ...notifications.cancel() ?? []]);
      resumed.current?.abort();
      clearTimeout(timer.current);
      pending.current?.abort();
      pending.current = null;
      writing.current = false;
    }
    function resume() {
      probe.cancel();
      if (active.current) return;
      active.current = true;
      resumed.current?.abort();
      resumed.current = new AbortController();
      checkAlert.current = Symbol();
      const session = resumed.current;
      opening?.begin(session.signal, announced.current, current.current?.workspaceId);
      announced.current = false;
      void run().then(refreshed => {
        const value = current.current;
        if (session.signal.aborted || session !== resumed.current || !value) return;
        const rule = interruptedRule;
        const { again, changed } = afterwards(value, interrupted);
        interruptedRule = undefined;
        interrupted = new Map();
        // Notifications are saved once more. Whether emails go out without asking is never decided twice by itself.
        if (refreshed) again.forEach(([id, next]) => void notifications.select([id], next));
        if (changed || (again.length && !refreshed) ||
            (rule && value.mailboxes.find(box => box.id === rule.id)?.policy !== rule.policy)) notSaved();
      });
      disconnect = subscribe(
        (signal, onEvent) => request('/events', { signal, onEvent }),
        invalidate,
        online => {
          const lost = connected.current && !online;
          connected.current = online;
          if (lost) invalidate();
        },
      );
    }

    const listener = AppState.addEventListener('change', state => {
      // A system biometric sheet briefly makes iOS inactive. Keep its
      // request alive. Only a true background transition invalidates it.
      if (state === 'active') resume();
      else if (state === 'background') {
        rating.reset();
        needsRefresh.current = true;
        setRevalidating(true);
        stop();
      }
    });
    if (AppState.currentState === 'active') resume();
    else void probe.check();
    return () => { startup.current = null; stop(); listener.remove(); };
  }, [run, request, rules, notifications, opening]);

  // Native response events can arrive after the app has already resumed.
  // Require a read started after the signal, without interrupting a write.
  const checkReview = useCallback(() => {
    if (!active.current) {
      announced.current = true;
      opening?.announce();
      return;
    }
    checkAlert.current = Symbol();
    if (resumed.current) opening?.begin(resumed.current.signal, true, current.current?.workspaceId, !writing.current);
    // Supersede a pre-tap read immediately. Writes cannot be interrupted.
    if (writing.current) dirty.current = true;
    else void run();
  }, [run, opening]);

  function save(id: string | readonly string[], update: Selection) {
    const value = current.current;
    if (!value?.canWrite || stale || failures.current ||
        value.workspaceId !== data?.workspaceId || value.user.id !== data.user.id) return Promise.resolve(false);
    const ids = typeof id === 'string' ? [id] : id;
    if ('notifications' in update) return notifications.select(ids, update.notifications);
    return ids.length === 1 ? rules.select(ids[0], update) : Promise.resolve(false);
  }

  function act(change: ApprovalChange, focused?: () => boolean) {
    refusal.current = undefined;
    const value = current.current;
    if (!value || value.workspaceId !== data?.workspaceId || value.user.id !== data.user.id ||
        value.noDelivery !== data.noDelivery || stale || failures.current || !canAct(value, change)) return Promise.resolve(false);
    return run(change, false, focused).then(done => {
      if (!done) rating.hold();
      else if (change.action === 'reject') rating.pass();
      else if (change.action === 'approve' && (value.noDelivery === false || testing))
        rating.approved(current.current?.attention.length === 0);
      return done;
    });
  }

  // One request, then one snapshot. Never repeats a request by itself: without a
  // clear answer it reads the account again and reports only what that shows.
  async function decideAll(change: BatchChange, focused: () => boolean): Promise<Settled | undefined> {
    const value = current.current;
    if (!value?.canWrite || value.workspaceId !== data?.workspaceId || value.user.id !== data.user.id ||
        value.noDelivery !== data.noDelivery || stale || failures.current) return undefined;
    const session = resumed.current;
    const reported = new Map<string, Outcome>();
    let sent = false;
    const answered = await run({ ...change, sent: () => { sent = true; }, report: results => results.forEach((outcome, id) => reported.set(id, outcome)) }, false, focused);
    if (!sent) return undefined;
    const fresh = () => !session?.signal.aborted && session === resumed.current;
    const known = fresh() && (answered || await run());
    const settled = settle(change, reported, known && fresh() ? current.current : undefined);
    // Whatever was not clearly decided is trouble. Otherwise it counts as one approval.
    if ([...settled.outcomes.values()].some(outcome => outcome !== 'done')) rating.hold();
    else if (change.action === 'reject') rating.pass();
    else if (value.noDelivery === false || testing) rating.approved(settled.data?.attention.length === 0);
    return settled;
  }

  function recover(command: RecoveryCommand, focused?: () => boolean) {
    const value = current.current;
    if (!value || stale || failures.current || !canRecover(value, command)) return Promise.resolve(false);
    return run(command, false, focused);
  }

  return { act, latest: () => current.current, refusal: () => refusal.current, reload: () => run(), decideAll, recover, checkReview, data, stale, revalidating, saving, pendingRule, pendingNotifications, refreshing, save, refresh: () => {
    if (active.current) void run(undefined, true);
    else void startup.current?.check();
  } };
}
