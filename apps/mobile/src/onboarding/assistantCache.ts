import { AccountAccessLost } from '../auth/accountTransport.ts';
import { AssistantScopeChanged, needsAssistant, readAssistantSnapshot, type AssistantStatus } from './assistantStatus.ts';

type Auth = Parameters<typeof readAssistantSnapshot>[0] & { environment: string };
type Hint = { workspaceId: string; connected: boolean; expires: number };
export type Snapshot = { workspaceId?: string; status?: AssistantStatus; hint?: Hint; unavailable?: boolean };
type Storage = {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
  digest(value: string): Promise<string>;
};

const lifetime = 120_000;

export function assistantView(snapshot: Snapshot | undefined, workspaceId?: string, now = Date.now()) {
  const mismatch = !!snapshot?.workspaceId && snapshot.workspaceId !== workspaceId;
  const hint = snapshot?.hint;
  const expired = !!hint && (hint.expires <= now || hint.expires > now + lifetime);
  return {
    mismatch,
    status: !mismatch && !expired ? snapshot?.status : undefined,
    unavailable: !mismatch && (!!snapshot?.unavailable || expired),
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
  return {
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
  const listeners = new Set<() => void>();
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
      active = undefined;
      checked = Date.now();
      generation++;
      const hint = { workspaceId: result.workspaceId, connected: !needsAssistant(result.status), expires: checked + lifetime };
      void hints?.write(auth, hint);
      publish({ ...result, hint });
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
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => snapshot,
  };
}
