import type { Access } from '../auth/Account';

type Device = { platform: 'ios' | 'android'; token: string };
type Registration = Device & { disabled?: boolean; installationId: string; userId: string; workspaceId: string };
type Owner = Pick<Registration, 'userId' | 'workspaceId'> & { request: Access['request'] };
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
    clear(): Promise<void>;
  };
  uuid(): string;
};

// Keep the registration private to this installation. Never infer opt-in from
// OS permission alone, especially when a second account uses this device.
export function createPushController({ native, read, save, consent, uuid }: Dependencies) {
  let owner: Owner | undefined;
  let state: State = 'off';
  let active: AbortController | undefined;
  let pending = Promise.resolve();
  let busy = false;
  let optingOut: Pick<Owner, 'userId' | 'workspaceId'> | undefined;
  const listeners = new Set<() => void>();
  const show = (value: State) => { state = value; listeners.forEach(fn => fn()); };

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
      const raw = await read();
      if (!raw || control.signal.aborted) return;
      const previous: Registration = JSON.parse(raw);
      if (userId !== null && previous.userId !== userId) return;
      const { platform, token, installationId, workspaceId } = previous;
      void native.unregisterAsync().catch(() => {});
      // Logout revokes this session's registration. Keep only the explicit
      // preference for this account and workspace, never a reusable token.
      const disabled = previous.disabled || (optingOut?.userId === previous.userId && optingOut.workspaceId === workspaceId);
      await (disabled ? consent.clear() : consent.remember(previous.userId, workspaceId)).catch(() => {});
      // Server deletion is scoped to the outgoing session. A later session
      // cannot retry it. Drop its device token even if the network is down.
      if (control.signal.aborted) return;
      await save(null).catch(() => {});
      if (control.signal.aborted || userId === null || !request) return;
      await request('/devices', { method: 'DELETE', body: { platform, token, installationId, workspaceId }, signal: control.signal });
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
    const current = () => owner === account && !control.signal.aborted;
    const update = (value: State) => { if (current()) show(value); };
    const send = async (method: 'POST' | 'DELETE', registration: Registration) => {
      const { platform, token, installationId, workspaceId } = registration;
      const timeout = setTimeout(() => control.abort(), 10000);
      try {
        const result = await account.request<{ user: { id: string }; workspaceId: string; ready: boolean }>('/devices', {
          method, signal: control.signal, body: { platform, token, installationId, workspaceId,
            ...(method === 'POST' && native.capabilities?.length ? { capabilities: [...native.capabilities] } : {}) },
        });
        if (result.user?.id !== account.userId || (method === 'POST' && result.workspaceId !== workspaceId) || typeof result.ready !== 'boolean') throw Error('Account changed');
        return result.ready;
      } finally { clearTimeout(timeout); }
    };
    const work = async () => {
      const raw = await read();
      if (!current()) return;
      const previous: Registration | null = raw ? JSON.parse(raw) : null;
      const mine = previous?.userId === account.userId && previous.workspaceId === account.workspaceId;
      const returning = !previous && await consent.matches(account.userId, account.workspaceId);
      if (!current()) return;
      const disable = async () => {
        if (returning || mine) await consent.clear();
        if (!current() || !mine) return;
        // A failed removal must never re-enable alerts during a later refresh.
        await save(JSON.stringify({ ...previous, disabled: true }));
        void native.unregisterAsync().catch(() => {});
        if (!current()) return;
        await send('DELETE', previous);
        if (current()) await save(null);
      };
      if (action === 'off' || (action === 'refresh' && mine && previous.disabled)) {
        try { await disable(); update('off'); }
        catch { if (owner === account && active === control) show('retryOff'); }
        return;
      }
      const permission = await native.statusAsync();
      if (!current()) return;
      if (permission === 'denied') {
        await disable();
        update('denied');
        return;
      }
      if (permission === 'unavailable') { update('unavailable'); return; }
      if (action === 'refresh' && ((!mine && !returning) || permission !== 'authorized')) { update('off'); return; }
      if (action === 'on') update('busy');
      let device: Device;
      try { device = await native.registerAsync(); }
      catch {
        update(await native.statusAsync() === 'denied' ? 'denied' : 'unavailable');
        return;
      }
      if (!current() || !device.token || !['ios', 'android'].includes(device.platform)) throw Error('Unavailable');
      const registration = {
        platform: device.platform, token: device.token, installationId: previous?.installationId ?? uuid(),
        userId: account.userId, workspaceId: account.workspaceId,
      };
      // Save the intent before transmitting so a lost response can be reconciled.
      await save(JSON.stringify(registration));
      // A fresh registration now owns the preference. A different account
      // enabling alerts on this phone also replaces the last signed-out owner.
      if (current() && (returning || action === 'on')) await consent.clear();
      if (current()) update(await send('POST', registration) ? 'on' : 'waiting');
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
    attach(userId: string, workspaceId: string, request: Owner['request']) {
      const account = { userId, workspaceId, request };
      owner = account;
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
  };
}
