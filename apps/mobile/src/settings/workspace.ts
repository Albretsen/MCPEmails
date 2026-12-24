import { WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { Access } from '../auth/Account';
import { isId, isRecord, type AppData } from './contract.ts';

type Request = Access['request'];
export type WorkspaceOption = { id: string; name?: string };

// Names are written by other people. Skip an entry that can't be shown rather
// than refuse the whole account over it.
export function workspaceOptions({ workspaces }: Pick<AppData, 'workspaces'>): WorkspaceOption[] {
  if (!Array.isArray(workspaces)) return [];
  return workspaces.flatMap(row => !isRecord(row) || !isId(row.id) ? []
    : [{ id: row.id, name: typeof row.name === 'string' && row.name.trim() ? row.name.trim().slice(0, 200) : undefined }]);
}

// Where a notification for the same person belongs when it isn't the workspace
// on screen. A workspace the server didn't list is never opened.
export function otherWorkspace(reference: unknown, data: Pick<AppData, 'user' | 'workspaceId' | 'workspaces'>) {
  if (!isRecord(reference) || reference.userId !== data.user.id || reference.workspaceId === data.workspaceId) return;
  return workspaceOptions(data).find(({ id }) => id === reference.workspaceId)?.id;
}

const sessions = new WeakMap<Request, Request>();
// The account's own request behind a workspace's, for code that compares sessions.
export const sessionRequest = (request: Request) => sessions.get(request) ?? request;

/**
 * Every request of one visit to one workspace. The id is fixed when the visit
 * starts, so a write can't land in the workspace opened after it, and an answer
 * that arrives after leaving is dropped. Without an id the server's default
 * workspace answers, as before workspaces could be switched.
 */
export function workspaceVisit(request: Request, id: string | undefined, lost: () => void) {
  let live = true;
  function leave() {
    if (!live) return;
    live = false;
    lost();
  }
  const bound: Request = async <T>(path: string, options?: Parameters<Request>[1]) => {
    if (!live) throw new Error('Workspace changed');
    // Only push registration names another workspace than the open one.
    const named = options?.workspaceId ?? id;
    let result: T;
    try {
      result = await request<T>(path, named ? { ...options, workspaceId: named } : options);
    } catch (error) {
      if (error instanceof WorkspaceUnavailable && id && error.workspaceId === id) leave();
      throw error;
    }
    if (!live) throw new Error('Workspace changed');
    // A server that ignored the choice must not fill this screen with another
    // workspace's mail.
    if (named && isRecord(result) && typeof result.workspaceId === 'string' && result.workspaceId !== named) {
      if (named === id) leave();
      throw new WorkspaceUnavailable(named);
    }
    return result;
  };
  sessions.set(bound, sessionRequest(request));
  return { request: bound, open() { live = true; }, close() { live = false; } };
}

type Storage = {
  digest(value: string): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

// Remembered on this phone for each account, also across sign-outs. It names a
// workspace and grants nothing: the server checks membership on every request.
export function workspaceChoice(storage: Storage) {
  let pending: Promise<unknown> = Promise.resolve();
  const key = async (environment: string, userId: string) =>
    'mcpemails.workspace.v1.' + await storage.digest(JSON.stringify([environment, userId]));
  return {
    async load(environment: string, userId: string | null) {
      if (!userId) return;
      await pending;
      const value = await key(environment, userId).then(storage.get).catch(() => null);
      return isId(value) ? value : undefined;
    },
    save(environment: string, userId: string | null, id?: string) {
      if (!userId) return Promise.resolve();
      const write = pending.then(async () => {
        const name = await key(environment, userId);
        await (id ? storage.set(name, id) : storage.remove(name));
      }).catch(() => {});
      pending = write;
      return write;
    },
  };
}

// Native code hands over a tapped notification once. This keeps it while the
// app moves to the workspace it belongs to. A newer tap wins.
export function heldTaps(now = Date.now) {
  type Kind = 'review' | 'notice';
  let held: { kind: Kind; input: unknown; until: number } | undefined;
  return {
    keep(kind: Kind, input: unknown) { held = { kind, input, until: now() + 60_000 }; },
    async take(kind: Kind, native: () => Promise<unknown>) {
      const fresh = await native().catch(() => null);
      if (held?.kind !== kind) return fresh;
      const { input, until } = held;
      held = undefined;
      return fresh ?? (now() < until ? input : null);
    },
  };
}
