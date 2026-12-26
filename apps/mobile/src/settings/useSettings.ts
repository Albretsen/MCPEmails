import { t } from '../i18n/index.ts';
import { rating } from '../rating/rating';
import type { approvalOpening } from '../notifications/opening';
import { initialRead } from './initialRead';
import { decisionForeground } from '../approval/foreground';
import { AccountAccessLost, hasStatus } from '../auth/accountTransport';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from '../auth/events';
import type { Access } from '../auth/Account';
import { AppState } from 'react-native';
import { undo } from '../ui/undo.ts';
import { createSettingsClient } from './client';
import { decisions } from './decisions';
import { outdated } from './feedState';
import { canRecover, canFinishRecovery, recovered } from './recovery';
import type { AppData, RecoveryCommand } from './contract';
import { createRuleWriter } from './ruleWriter';
import type { PendingRule, RuleChange } from './presentation';
import { lasting } from './workspace';

type Request = Access['request'];

/** A switch has gone back by itself, or several together. */
export const notSaved = () => { undo.tell({ message: t('Couldn’t save the change. Check your connection and try again.'), failed: true, about: 'settings' }); };

// One in-flight read, superseded by saves and
// invalidated immediately when the app leaves the foreground.
// Approving, rejecting and most changes go their own way (decisions.ts, useEdits.ts). `data` is already without what was just decided,
// for every list, count and badge. `untouched` still has it until the server agrees: it is what may be stored.
export function useSettings(request: Request, onResume: (value: AppData, signal: AbortSignal) => Promise<void>, opening?: ReturnType<typeof approvalOpening>,
  /** Shown as after any return to the app. What is done with it waits until it is read again, except a decision. */
  before?: AppData) {
  const client = useMemo(() => createSettingsClient(request), [request]);
  const [known, setData] = useState(before);
  const data = useSyncExternalStore(decisions.subscribe, () => decisions.visible(request, known));
  const untouched = useSyncExternalStore(decisions.subscribe, () => decisions.kept(request, known));
  const [revalidating, setRevalidating] = useState(!!before);
  const needsRefresh = useRef(!!before);
  const [stale, setStale] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const checkedAt = useRef(0);
  const [saving, setSaving] = useState(false);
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
  const connected = useRef(false);
  const dirty = useRef(false);
  const writing = useRef(false);

  const show = useCallback((value: AppData) => {
    if (JSON.stringify(current.current) === JSON.stringify(value)) return;
    current.current = value;
    setData(value);
  }, []);

  const run = useCallback(async function sync(
    write?: RecoveryCommand | { id: string; update: RuleChange },
    manual = false,
    focused?: () => boolean,
  ): Promise<boolean> {
    if (write && 'action' in write && write.action !== 'reconnect') {
      // Face ID can leave the JS event cache inactive. Read UIKit again at the
      // write boundary and re-check focus, session and revision after the await.
      const session = resumed.current;
      const before = current.current;
      if (!before || !session || !focused) return false;
      const valid = () => !session.signal.aborted && session === resumed.current && focused();
      if (!await decisionForeground(valid) || !valid() || !current.current || failures.current) return false;
      if (!canFinishRecovery(before, current.current, write)) return false;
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
    }, write ? 35000 : 12000);
    writing.current = !!write;
    setSaving(!!write);
    setRefreshing(manual);

    try {
      const value = write && 'action' in write ? await client.recover(write, signal)
        : write ? await client.setPolicy(write.id, write.update.policy, write.update.expectedPolicy, signal)
        : await client.load(signal);
      if (signal.aborted || pending.current !== controller) return false;
      show(value);
      needsRefresh.current = false;
      setRevalidating(false);
      failures.current = 0;
      checkedAt.current = Date.now();
      setStale(false);
      setUnsure(false);
      decisions.seen(request, value);
      if (!write) {
        // Resolve a tap only against the read started for this notification.
        if (checkAfterRead && checkAfterRead === checkAlert.current && resumed.current && !resumed.current.signal.aborted) {
          checkAlert.current = undefined;
          void onResume(value, resumed.current.signal);
        }
        return true;
      }
      if ('action' in write) return recovered(value, write);
      return value.mailboxes.find(item => item.id === write.id)?.policy === write.update.policy;
    } catch (error) {
      if (pending.current === controller) {
        if (checkAfterRead && checkAfterRead === checkAlert.current) opening?.fail();
        if (error instanceof AccountAccessLost) {
          resumed.current?.abort();
          current.current = undefined;
          setData(undefined);
        }
        rating.hold();
        // The server turned a renewal down, so the connection works. Read the account
        // again at once. The screen says itself what failed.
        if (write && 'action' in write && write.action === 'renew' && hasStatus(error)) dirty.current = true;
        else {
          setStale(true);
          setUnsure(outdated(checkedAt.current));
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
  }, [client, request, onResume, opening, show]);

  /** The account, unless something says that it may be out of date. */
  const fresh = useCallback(() => active.current && !needsRefresh.current && !failures.current ? current.current : undefined, []);

  /** An answer to something that went its own way. A read that is under way can still be from before it, and after a
   * failed one there is a connection again. */
  const accept = useCallback((value: AppData) => {
    show(value);
    if (writing.current) dirty.current = true;
    else if (pending.current || failures.current) void run();
  }, [show, run]);

  const reading = useRef<Promise<AppData | undefined>>(undefined);
  /** The account as the server has it now, for something that was made from an older one. Nothing: it didn’t say.
   * Shared, because every read takes the place of the one before it. */
  const read = useCallback(() => reading.current ??= (async () => {
    for (let before = failures.current; ; before = failures.current) {
      if (await run()) return current.current;
      // Another read can take the place of this one. That is no reason to give up.
      if (!active.current || writing.current || failures.current > before) return;
    }
  })().finally(() => { reading.current = undefined; }), [run]);

  const rules = useMemo(() => createRuleWriter({
    shown: () => current.current, fresh, read,
    write: (id, update) => run({ id, update }),
    display: displayRule,
    failed() {
      if (active.current && AppState.currentState === 'active') {
        notSaved();
        void run();
      }
    },
  }), [run, read, fresh]);

  useEffect(() => {
    let disconnect: (() => void) | undefined;
    let interrupted: ReturnType<typeof rules.cancel>;
    const probe = initialRead(decisionForeground, resume, () => { setStale(true); setUnsure(outdated(checkedAt.current)); });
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
      interrupted = rules.cancel() ?? interrupted;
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
      void run().then(() => {
        const value = current.current;
        if (session.signal.aborted || session !== resumed.current || !value) return;
        const rule = interrupted;
        interrupted = undefined;
        // Whether emails go out without asking is never decided twice by itself.
        if (rule && value.mailboxes.find(box => box.id === rule.id)?.policy !== rule.policy) notSaved();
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
  }, [run, request, rules, opening]);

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

  function save(id: string, update: RuleChange) {
    const value = current.current;
    if (!value?.canWrite || value.workspaceId !== data?.workspaceId || value.user.id !== data.user.id) return Promise.resolve(false);
    return rules.select(id, update);
  }

  async function recover(command: RecoveryCommand, focused?: () => boolean) {
    const value = current.current;
    if (!value || !canRecover(value, command)) return false;
    // What was done just before the app was left is still told (decisionQueue.ts does the same for a decision).
    if (!active.current && command.action !== 'reconnect') return createSettingsClient(lasting(request, { userId: value.user.id, workspaceId: value.workspaceId }))
      .recover(command).then(answer => recovered(answer, command), () => false);
    if (fresh()) return run(command, false, focused);
    const now = await read();
    return !!now && canRecover(now, command) && run(command, false, focused);
  }

  return { latest: () => decisions.visible(request, current.current), account: () => decisions.kept(request, current.current), reload: () => run(),
    fresh, accept, recover, checkReview, data, untouched, stale, unsure, revalidating, saving, pendingRule, refreshing, save, refresh: () => {
    if (active.current) void run(undefined, true);
    else void startup.current?.check();
  } };
}
