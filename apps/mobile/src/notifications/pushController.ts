import { WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { Access } from '../auth/Account';

type Device = { platform: 'ios' | 'android'; token: string };
// One per workspace, each with an installation id of its own. `badge` says
// whether its alerts count on the icon.
type Registration = Device & { disabled?: boolean; installationId: string; userId: string; workspaceId: string; badge?: boolean };
type Owner = Pick<Registration, 'userId' | 'workspaceId'> & { request: Access['request']; others: readonly string[] };
type State = 'off' | 'on' | 'busy' | 'denied' | 'unavailable' | 'waiting' | 'error' | 'retryOff';
type Dependencies = {
  native: null | {
    // What the native side can show. Absent in builds before 0.2.0.
    capabilities?: readonly string[];
    registerAsync(): Promise<Device>;
    unregisterAsync(): Promise<void>;
    statusAsync(): Promise<string>;
  };
  read(): Promise<string | null>;
  save(value: string | null): Promise<void>;
  consent: {
    matches(userId: string, workspaceId: string): Promise<boolean>;
    remember(userId: string, workspaceId: string): Promise<void>;
    clear(userId: string, workspaceId: string): Promise<void>;
  };
  uuid(): string;
  now?(): number;
};

// Builds before 0.3.0 saved one registration, not a list.
function parse(raw: string | null): Registration[] {
  if (!raw) return [];
  const value = JSON.parse(raw);
  return Array.isArray(value) ? value : [value];
}
const renewal = 24 * 60 * 60 * 1000;

// Keep the registration private to this installation. Never infer opt-in from
// OS permission alone, especially when a second account uses this device.
export function createPushController({ native, read, save, consent, uuid, now = Date.now }: Dependencies) {
  let owner: Owner | undefined;
  let state: State = 'off';
  let active: AbortController | undefined;
  let pending = Promise.resolve();
  let busy = false;
  // Another workspace of this account sends alerts to this phone.
  let elsewhere = false;
  // When the server last took each registration, by installation id. Only in
  // memory and only for this sign-in: a new session ends the rows of the old one.
  let posted = new Map<string, number>();
  let optingOut: Pick<Owner, 'userId' | 'workspaceId'> | undefined;
  const listeners = new Set<() => void>();
  const show = (value: State) => { state = value; listeners.forEach(fn => fn()); };
  const store = (list: Registration[]) => save(list.length ? JSON.stringify(list) : null);

  // Never wait behind a permission dialog to sign out. Native cleanup can
  // finish independently, even if the connection is already gone.
  async function signOut(userId: string | null | undefined = owner?.userId, request = owner?.request) {
    // A cold locked session has no bearer. Null explicitly requests local
    // device cleanup, with no fallback to a previously attached transport.
    if (!native || (userId !== null && (!userId || !request))) return;
    active?.abort();
    pending = Promise.resolve();
    busy = false;
    const control = new AbortController();
    const remove = async () => {
      const list = parse(await read());
      const leaving = list.filter(row => userId === null || row.userId === userId);
      if (!leaving.length || control.signal.aborted) return;
      void native.unregisterAsync().catch(() => {});
      // Logout revokes this session's registrations. Keep only the explicit
      // preference for this account and each workspace, never a reusable token.
      for (const previous of leaving) {
        const { workspaceId } = previous;
        const disabled = previous.disabled || (optingOut?.userId === previous.userId && optingOut.workspaceId === workspaceId);
        await (disabled ? consent.clear(previous.userId, workspaceId) : consent.remember(previous.userId, workspaceId)).catch(() => {});
      }
      // Server deletion is scoped to the outgoing session. A later session
      // cannot retry it. Drop its device token even if the network is down.
      if (control.signal.aborted) return;
      await store(list.filter(row => !leaving.includes(row))).catch(() => {});
      if (control.signal.aborted || userId === null || !request) return;
      await Promise.allSettled(leaving.map(({ platform, token, installationId, workspaceId }) =>
        request('/devices', { method: 'DELETE', body: { platform, token, installationId, workspaceId }, signal: control.signal })));
    };
    const deadline = setTimeout(() => control.abort(), 1800);
    try {
      await Promise.race([remove().catch(() => {}), new Promise<void>(done =>
        control.signal.addEventListener('abort', () => done(), { once: true }))]);
    } finally { clearTimeout(deadline); }
  }

  function run(action: 'refresh' | 'on' | 'off') {
    const account = owner;
    if (!account || !native) return Promise.resolve();
    if (action === 'off') {
      optingOut = { userId: account.userId, workspaceId: account.workspaceId };
      show('busy');
    }
    if (action === 'on') optingOut = undefined;
    if (busy && (action === 'refresh' || (action === 'on' && state === 'busy'))) return pending;
    busy = true;
    const control = new AbortController();
    active?.abort();
    active = control;
    const taken = posted;
    const current = () => owner === account && !control.signal.aborted;
    const update = (value: State) => { if (current()) show(value); };
    const send = async (method: 'POST' | 'DELETE', registration: Registration) => {
      const { platform, token, installationId, workspaceId } = registration;
      // The icon counts the open workspace only.
      const capabilities = native.capabilities?.filter(name => registration.badge || name !== 'badge');
      const timeout = setTimeout(() => control.abort(), 10000);
      try {
        const result = await account.request<{ user: { id: string }; workspaceId: string; ready: boolean }>('/devices', {
          // A removal needs no access to the workspace. It may be gone by now.
          ...(method === 'POST' ? { workspaceId } : {}),
          method, signal: control.signal, body: { platform, token, installationId, workspaceId,
            ...(method === 'POST' && capabilities?.length ? { capabilities } : {}) },
        });
        if (result.user?.id !== account.userId || (method === 'POST' && result.workspaceId !== workspaceId) || typeof result.ready !== 'boolean') throw Error('Account changed');
        return result.ready;
      } finally { clearTimeout(timeout); }
    };
    const work = async () => {
      let list = parse(await read());
      if (!current()) return;
      const find = (workspaceId: string) => list.find(row => row.userId === account.userId && row.workspaceId === workspaceId);
      const put = (next: Registration) => store(list = [...list.filter(row => row !== find(next.workspaceId)), next]);
      const drop = (workspaceId: string) => store(list = list.filter(row => row !== find(workspaceId)));
      const following = () => list.some(row => row.userId === account.userId && row.workspaceId !== account.workspaceId && !row.disabled);
      // Another account's registration means its owner hasn't left this phone.
      const foreign = list.some(row => row.userId !== account.userId);
      const returns = async (workspaceId: string) => !foreign && !find(workspaceId) && await consent.matches(account.userId, workspaceId);
      const remove = async (previous: Registration) => {
        await consent.clear(account.userId, previous.workspaceId);
        if (!current()) return;
        // A failed removal must never re-enable alerts during a later refresh.
        await put({ ...previous, disabled: true });
        if (!list.some(row => row.userId === account.userId && !row.disabled)) void native.unregisterAsync().catch(() => {});
        if (!current()) return;
        await send('DELETE', previous);
        if (current()) await drop(previous.workspaceId);
      };
      const mine = find(account.workspaceId);
      const returning = await returns(account.workspaceId);
      if (!current()) return;
      elsewhere = following();
      const disable = async () => {
        if (returning) await consent.clear(account.userId, account.workspaceId);
        if (mine && current()) await remove(mine);
      };
      let device: Device | undefined;
      // Alerts from the person's other workspaces keep coming whichever one is
      // open. A failure here never shows as the open workspace's state.
      const follow = async () => {
        for (const workspaceId of new Set([...list.filter(row => row.userId === account.userId).map(row => row.workspaceId), ...account.others])) {
          if (workspaceId === account.workspaceId || !current()) continue;
          const saved = find(workspaceId);
          try {
            if (saved?.disabled) { await remove(saved); continue; }
            const back = await returns(workspaceId);
            if (!current() || (!saved && !back)) continue;
            device ??= await native.registerAsync();
            if (!current() || !device.token) return;
            if (saved?.token === device.token && saved.platform === device.platform && saved.badge === false &&
                now() - (taken.get(saved.installationId) ?? -Infinity) < renewal) continue;
            const next = { platform: device.platform, token: device.token, installationId: saved?.installationId ?? uuid(),
              userId: account.userId, workspaceId, badge: false };
            await put(next);
            if (back && current()) await consent.clear(account.userId, workspaceId);
            if (current() && await send('POST', next)) taken.set(next.installationId, now());
          } catch (error) {
            if (error instanceof WorkspaceUnavailable && error.workspaceId === workspaceId && current()) await drop(workspaceId).catch(() => {});
          }
        }
        if (current() && elsewhere !== following()) { elsewhere = !elsewhere; show(state); }
      };
      if (action === 'off' || (action === 'refresh' && mine?.disabled)) {
        try { await disable(); update('off'); }
        catch { if (owner === account && active === control) show('retryOff'); }
        if (action === 'refresh' && current() && await native.statusAsync() === 'authorized') await follow();
        return;
      }
      const permission = await native.statusAsync();
      if (!current()) return;
      if (permission === 'denied') {
        await disable();
        for (const row of list.filter(row => row.userId === account.userId)) if (current()) await remove(row).catch(() => {});
        for (const workspaceId of account.others) if (current()) await consent.clear(account.userId, workspaceId).catch(() => {});
        elsewhere = false;
        update('denied');
        return;
      }
      if (permission === 'unavailable') { update('unavailable'); return; }
      if (action === 'refresh' && ((!mine && !returning) || permission !== 'authorized')) {
        update('off');
        if (permission === 'authorized') await follow();
        return;
      }
      if (action === 'on') update('busy');
      try { device = await native.registerAsync(); }
      catch {
        update(await native.statusAsync() === 'denied' ? 'denied' : 'unavailable');
        return;
      }
      if (!current() || !device.token || !['ios', 'android'].includes(device.platform)) throw Error('Unavailable');
      const registration = {
        platform: device.platform, token: device.token, installationId: mine?.installationId ?? uuid(),
        userId: account.userId, workspaceId: account.workspaceId, badge: true,
      };
      // Turning alerts on hands the phone to this account.
      list = list.filter(row => row.userId === account.userId);
      // Save the intent before transmitting so a lost response can be reconciled.
      await put(registration);
      // A fresh registration now owns the preference. A different account
      // enabling alerts on this phone also replaces the last signed-out owner.
      if (current() && (returning || action === 'on')) await consent.clear(account.userId, account.workspaceId);
      if (current()) update(await send('POST', registration) ? 'on' : 'waiting');
      await follow();
    };
    const job = pending.then(work).catch(() => {
      if (owner === account && active === control) show(action === 'off' ? 'retryOff' : 'error');
    }).finally(() => {
      if (active === control) busy = false;
    });
    pending = job;
    return job;
  }

  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    snapshot: () => state,
    // True while a workspace that isn't open sends alerts to this phone.
    elsewhere: () => elsewhere,
    attach(userId: string, workspaceId: string, request: Owner['request'], others: readonly string[] = []) {
      const account = { userId, workspaceId, request, others };
      owner = account;
      elsewhere = false;
      show(native ? 'off' : 'unavailable');
      void run('refresh');
      return () => {
        if (owner !== account) return;
        owner = undefined;
        active?.abort();
        busy = false;
      };
    },
    refresh: () => run('refresh'),
    enable: () => run('on'),
    disable: () => run('off'),
    signOut,
    // The session ended, also when the server ended it and nothing was sent.
    // A late answer for the old one only reaches the map it started with.
    sessionEnded() { posted = new Map(); },
  };
}
