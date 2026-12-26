import type { Memory } from '../approval/memory.ts';
import { AccountAccessLost } from '../auth/accountTransport.ts';
import { isRecord } from '../settings/contract.ts';
import { AssistantScopeChanged, connectedAssistant, type AssistantResult, needsAssistant, readAssistantSnapshot, canonicalTime, type Milestone, type AssistantStatus } from './assistantStatus.ts';

type Auth = Parameters<typeof readAssistantSnapshot>[0] & { environment: string };
type Hint = { workspaceId: string; connected: boolean; expires: number };
export type Snapshot = {
  workspaceId?: string;
  status?: AssistantStatus;
  hint?: Hint;
  unavailable?: boolean;
  milestone?: Milestone;
};
type Storage = {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
  digest(value: string): Promise<string>;
  getCompletion?(key: string): Promise<string | null>;
  setCompletion?(key: string, value: string): Promise<void>;
};

const lifetime = 120_000;
/** The last answer on the phone (src/storage), for the pages to show. It is never put in a snapshot. */
const copy = 'copy/assistants';
/** An app that was updated since can have written it in another way. */
const readable = (value: unknown): value is AssistantStatus => isRecord(value) && Array.isArray(value.initialized) &&
  [value.profiles, value.disconnected].every(list => list === undefined || Array.isArray(list));

// Completion concerns onboarding only. A newer server reset starts another
// round. Loss of a key, a legacy response and stale replicas cannot do so.
export function advanceMilestone(previous?: Milestone, next?: Milestone) {
  if (!previous || !next) return next ?? previous;
  const before = previous.resetAt ?? '';
  const after = next.resetAt ?? '';
  return after > before || (after === before && !previous.completed) ? next : previous;
}

export function assistantView(snapshot: Snapshot | undefined, workspaceId?: string, now = Date.now()) {
  const mismatch = !!snapshot?.workspaceId && snapshot.workspaceId !== workspaceId;
  const hint = snapshot?.hint;
  const expired = !!hint && (hint.expires <= now || hint.expires > now + lifetime);
  return {
    mismatch,
    completed: !mismatch && snapshot?.workspaceId === workspaceId ? snapshot?.milestone?.completed : undefined,
    status: !mismatch && !expired ? snapshot?.status : undefined,
    unavailable: !mismatch && (!!snapshot?.unavailable || expired || (!!snapshot?.status && !snapshot.milestone)),
    // The hint is for sizing and visibility only, never proof in a guide.
    hint: !mismatch && !expired && hint?.workspaceId === workspaceId ? hint?.connected : undefined,
  };
}

// One encrypted device-local record. A different owner displaces it. Queue
// deletion after pending writes, including a logout during a background read.
export function assistantHints(storage: Storage) {
  // A lock can unmount the app during browser sign-in. Keep only the
  // baseline and opaque attempt in memory, never in device storage.
  let returning: { owner: string; expires: number; baseline?: Milestone; attempt?: string } | undefined;
  const owner = (auth: Auth, workspace: string) => JSON.stringify([auth.environment, auth.userId, workspace]);
  let pending = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>) {
    const result = pending.then(task).catch(() => undefined);
    pending = result.then(() => {});
    return result;
  }
  const scope = (auth: Auth) => storage.digest(JSON.stringify([auth.environment, auth.userId]));
  const key = (auth: Auth, workspaceId: string) =>
    storage.digest(JSON.stringify([auth.environment, auth.userId, workspaceId]));
  return {
    // This receipt survives logout. Its hashed scope contains no readable
    // user/workspace identifiers. It never conveys live access or consent.
    completion: (auth: Auth, workspaceId: string) => enqueue(async (): Promise<Milestone | undefined> => {
      if (!storage.getCompletion) return;
      const raw = await storage.getCompletion(await key(auth, workspaceId));
      if (!raw) return;
      const row = JSON.parse(raw);
      if (typeof row?.completed !== 'boolean' || !(row.resetAt === null || canonicalTime(row.resetAt))) return;
      return { completed: row.completed, resetAt: row.resetAt };
    }),
    remember: (auth: Auth, workspaceId: string, milestone: Milestone) => enqueue(async () => {
      if (storage.setCompletion) await storage.setCompletion(await key(auth, workspaceId), JSON.stringify(milestone));
    }),
    started(auth: Auth, workspace: string, baseline?: Milestone) {
      returning = { owner: owner(auth, workspace), expires: Date.now() + 300000, baseline };
    },
    returning(auth: Auth, workspace: string) {
      if (returning?.owner === owner(auth, workspace) && returning.expires > Date.now()) return returning;
    },
    finished(auth: Auth, workspace: string) {
      if (returning?.owner === owner(auth, workspace)) returning = undefined;
    },
    clear: () => { returning = undefined; return enqueue(storage.remove); },
    read: (auth: Auth) => enqueue(async (): Promise<Hint | undefined> => {
      const raw = await storage.get();
      if (!raw) return;
      const value = JSON.parse(raw);
      const now = Date.now();
      if (value?.owner === await scope(auth) && typeof value.workspaceId === 'string' && value.workspaceId &&
          typeof value.connected === 'boolean' && Number.isFinite(value.expires) &&
          value.expires > now && value.expires <= now + lifetime) {
        const { workspaceId, connected, expires } = value;
        return { workspaceId, connected, expires };
      }
      await storage.remove();
    }),
    write: (auth: Auth, hint: Hint) => enqueue(async () => {
      await storage.set(JSON.stringify({ ...hint, owner: await scope(auth) }));
    }),
  };
}

// Bound to a single signed-in React tree. Prefetch may beat Settings, so
// consumers must still match both the signed-in user and the workspace.
export function createAssistantCache(auth: Auth, hints?: ReturnType<typeof assistantHints>,
  /** What the phone keeps of a workspace. */
  kept?: (workspaceId: string) => Memory) {
  let snapshot: Snapshot = {};
  let checked = 0;
  let generation = 0;
  let active: AbortController | undefined;
  let setup: { workspaceId: string; attempt?: string } | undefined;
  let pendingAttempt: { workspaceId: string; attempt: string; expires: number } | undefined;
  let lastAttempt: string | undefined;
  let success: ReturnType<typeof connectedAssistant>;
  let receipt: { workspaceId: string; promise: Promise<Milestone | undefined> } | undefined;
  const listeners = new Set<() => void>();
  function restore(workspaceId: string) {
    if (!hints) return;
    if (receipt?.workspaceId === workspaceId) return receipt.promise;
    const version = generation;
    const promise = hints.completion(auth, workspaceId).then(value => {
      // Never present a cached negative answer on cold launch. It might
      // have completed on another device while this one was signed out.
      if (version === generation && value?.completed && !snapshot.status &&
          (!snapshot.workspaceId || snapshot.workspaceId === workspaceId)) {
        publish({ ...snapshot, workspaceId, milestone: value });
      }
      return value;
    });
    receipt = { workspaceId, promise };
    return promise;
  }
  function publish(value: Snapshot) {
    snapshot = value;
    listeners.forEach(notify => notify());
  }
  /** Only the status, never the attempt or credential ID. */
  function keep(workspaceId: string, status: AssistantStatus) {
    const shelf = kept?.(workspaceId);
    if (shelf && JSON.stringify(shelf.get(copy)) !== JSON.stringify(status)) shelf.set(copy, status);
  }
  function cancel() {
    active?.abort();
    active = undefined;
  }
  function reset() {
    generation++;
    cancel();
    checked = 0;
    setup = undefined;
    pendingAttempt = lastAttempt = undefined;
    success = undefined;
    receipt = undefined;
    publish({});
  }
  async function hydrate() {
    const version = generation;
    const hint = await hints?.read(auth);
    if (version === generation && hint && !snapshot.status) publish({ ...snapshot, hint });
  }
  async function refresh(workspaceId?: string, force = false) {
    if (workspaceId && ((snapshot.workspaceId && snapshot.workspaceId !== workspaceId) ||
        (snapshot.hint && snapshot.hint.workspaceId !== workspaceId))) {
      reset();
      void hints?.clear();
    }
    if (workspaceId) void restore(workspaceId);
    if (force) cancel();
    if (active || (!force && checked && Date.now() - checked < 5000)) return;
    if (snapshot.unavailable && !snapshot.status && force) publish({ ...snapshot, unavailable: false });
    const request = new AbortController();
    active = request;
    const failed = () => {
      if (active !== request) return;
      active = undefined;
      publish({ ...snapshot, unavailable: true });
    };
    const timer = setTimeout(() => { request.abort(); failed(); }, 10000);
    request.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    try {
      const result = await readAssistantSnapshot(auth, request.signal);
      if (active !== request) return;
      if (workspaceId && result.workspaceId !== workspaceId) throw new AssistantScopeChanged();
      const returning = hints?.returning(auth, result.workspaceId);
      const previous = (snapshot.workspaceId === result.workspaceId ? snapshot.milestone : undefined)
        ?? returning?.baseline;
      const saved = await restore(result.workspaceId);
      if (active !== request) return;
      const prior = advanceMilestone(saved, previous);
      const milestone = advanceMilestone(prior, result.milestone);
      if (milestone && (milestone.completed || milestone.resetAt) &&
          (saved?.completed !== milestone.completed || saved.resetAt !== milestone.resetAt)) {
        receipt = { workspaceId: result.workspaceId, promise: Promise.resolve(milestone) };
        void hints?.remember(auth, result.workspaceId, milestone);
      }
      // Initial onboarding can finish by tool activity. Additional setups
      // need a fresh redemption tied to this particular paired handoff.
      const live = connectedAssistant(result.status);
      const initial = previous?.completed === false && !prior?.completed && previous.resetAt === milestone?.resetAt;
      const expected = pendingAttempt?.workspaceId === result.workspaceId && pendingAttempt.expires > Date.now()
        ? pendingAttempt.attempt : returning?.attempt;
      const attempt = result.connection?.attempt;
      const matched = attempt && attempt === expected && attempt !== lastAttempt &&
        result.milestone?.resetAt === milestone?.resetAt;
      if ((initial || matched) && milestone?.completed && live) {
        success = live;
        pendingAttempt = undefined;
        hints?.finished(auth, result.workspaceId);
      }
      if (attempt) lastAttempt = attempt;
      if (!milestone?.completed || !live || (success && success !== live)) success = undefined;
      active = undefined;
      checked = Date.now();
      generation++;
      const hint = { workspaceId: result.workspaceId, connected: !needsAssistant(result.status), expires: checked + lifetime };
      void hints?.write(auth, hint);
      keep(result.workspaceId, result.status);
      publish({ workspaceId: result.workspaceId, status: result.status, milestone, hint });
    } catch (error) {
      if (active !== request) return;
      if (error instanceof AccountAccessLost || error instanceof AssistantScopeChanged) {
        reset();
        void hints?.clear();
        publish({ unavailable: true });
      } else failed();
    } finally { clearTimeout(timer); }
  }
  return {
    userId: auth.userId, environment: auth.environment, refresh, reset, cancel, hydrate,
    beginSetup(workspaceId: string) {
      const baseline = snapshot.workspaceId === workspaceId ? snapshot.milestone : undefined;
      hints?.started(auth, workspaceId, baseline);
      setup = { workspaceId };
      pendingAttempt = undefined;
    },
    expectSetup(workspaceId: string, attempt: string) {
      if (setup?.workspaceId !== workspaceId || !/^[\w-]{43}$/.test(attempt) || attempt === lastAttempt) return;
      setup.attempt = attempt;
      pendingAttempt = { workspaceId, attempt, expires: Date.now() + 300000 };
      const returning = hints?.returning(auth, workspaceId);
      if (returning) returning.attempt = attempt;
    },
    endSetup(workspaceId: string, verified?: AssistantResult) {
      if (setup?.workspaceId !== workspaceId) return;
      const expected = setup.attempt;
      setup = undefined;
      // The monitor already checked this receipt against the exact launch.
      // Carry only the status into the UI, never the attempt or credential ID.
      if (verified?.workspaceId === workspaceId && verified.milestone?.completed &&
          expected && verified.connection?.attempt === expected && expected !== lastAttempt &&
          (!snapshot.workspaceId || snapshot.workspaceId === workspaceId) &&
          advanceMilestone(snapshot.milestone, verified.milestone)?.resetAt === verified.milestone.resetAt) {
        cancel();
        generation++;
        const { milestone, status } = verified;
        hints?.finished(auth, workspaceId);
        lastAttempt = expected;
        pendingAttempt = undefined;
        success = connectedAssistant(status);
        receipt = { workspaceId, promise: Promise.resolve(milestone) };
        void hints?.remember(auth, workspaceId, milestone);
        const hint = { workspaceId, connected: true, expires: Date.now() + lifetime };
        void hints?.write(auth, hint);
        keep(workspaceId, status);
        publish({ workspaceId, milestone, status, hint });
      } else if (success) listeners.forEach(notify => notify());
    },
    takeSuccess() {
      if (!success || setup) return false;
      const name = success;
      success = undefined;
      return name;
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => snapshot,
    /** What the server said last about this workspace, also before the app was closed. Only to be shown until it says
     * something newer: it finishes no step, is no proof in a guide and gives no feedback. For that there is `snapshot`. */
    last(workspaceId: string): AssistantStatus | undefined {
      const status = kept?.(workspaceId).get<unknown>(copy);
      return readable(status) ? status : undefined;
    },
  };
}
