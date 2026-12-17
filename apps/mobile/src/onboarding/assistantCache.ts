import { AccountAccessLost } from '../auth/accountTransport.ts';
import { AssistantScopeChanged, needsAssistant, readAssistantSnapshot, canonicalTime, type Milestone, type AssistantStatus } from './assistantStatus.ts';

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
    clear: () => enqueue(storage.remove),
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
export function createAssistantCache(auth: Auth, hints?: ReturnType<typeof assistantHints>) {
  let snapshot: Snapshot = {};
  let checked = 0;
  let generation = 0;
  let active: AbortController | undefined;
  let setup: { workspaceId: string; completed: boolean } | undefined;
  let success = false;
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
  function cancel() {
    active?.abort();
    active = undefined;
  }
  function reset() {
    generation++;
    cancel();
    checked = 0;
    setup = undefined;
    success = false;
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
      const previous = snapshot.workspaceId === result.workspaceId ? snapshot.milestone : undefined;
      const saved = await restore(result.workspaceId);
      if (active !== request) return;
      const prior = advanceMilestone(saved, previous);
      const milestone = advanceMilestone(prior, result.milestone);
      if (milestone && (milestone.completed || milestone.resetAt) &&
          (saved?.completed !== milestone.completed || saved.resetAt !== milestone.resetAt)) {
        receipt = { workspaceId: result.workspaceId, promise: Promise.resolve(milestone) };
        void hints?.remember(auth, result.workspaceId, milestone);
      }
      // Only a transition seen in this unlocked session earns feedback.
      // No connection IDs, browser attempts or success events are persisted.
      const live = !needsAssistant(result.status);
      if (previous?.completed === false && !prior?.completed && milestone?.completed &&
          previous.resetAt === milestone.resetAt && live) success = true;
      if (!milestone?.completed || !live) success = false;
      active = undefined;
      checked = Date.now();
      generation++;
      const hint = { workspaceId: result.workspaceId, connected: !needsAssistant(result.status), expires: checked + lifetime };
      void hints?.write(auth, hint);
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
      setup = { workspaceId, completed: snapshot.workspaceId === workspaceId && !!snapshot.milestone?.completed };
    },
    endSetup(workspaceId: string, verified = false) {
      if (setup?.workspaceId !== workspaceId) return;
      // A verified fresh attempt can finish before the launch prefetch.
      // Without a known reset date, leave persistence to the next GET.
      if (verified && !setup.completed && (!snapshot.workspaceId || snapshot.workspaceId === workspaceId)) success = true;
      setup = undefined;
      // The browser monitor already validated the exact attempt against
      // GET /assistant. Retire the CTA before the sheet finishes closing.
      if (verified && snapshot.workspaceId === workspaceId && snapshot.milestone?.completed === false) {
        success = true;
        const milestone = { ...snapshot.milestone, completed: true };
        receipt = { workspaceId, promise: Promise.resolve(milestone) };
        void hints?.remember(auth, workspaceId, milestone);
        publish({ ...snapshot, milestone });
      } else if (success) listeners.forEach(notify => notify());
    },
    takeSuccess() {
      if (!success || setup) return false;
      success = false;
      return true;
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => snapshot,
  };
}
