import { hasStatus, WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { Access } from '../auth/Account';
import type { PreviewChoice, PreviewKey } from './previewChoice.ts';

type Device = { platform: 'ios' | 'android'; token: string };
// One per workspace, each with an installation id of its own. `badge` says
// whether its alerts count on the icon, `preview` which key the server has for
// it. `unsent`: the server hasn't taken it yet.
type Registration = Device & { disabled?: boolean; installationId: string; userId: string; workspaceId: string; badge?: boolean;
  preview?: string; unsent?: boolean };
type Owner = Pick<Registration, 'userId' | 'workspaceId'> & { request: Access['request']; others: readonly string[] };
export type PushState = 'off' | 'on' | 'busy' | 'denied' | 'unavailable' | 'waiting' | 'error' | 'retryOff';
type SubjectState = 'off' | 'on' | 'error' | 'retryOff';
type Dependencies = {
  native: null | {
    // What the native side can show. Absent in builds before 0.2.0. `preview`
    // is only sent along with a key, `badge` only for the open workspace.
    capabilities?: readonly string[];
    registerAsync(): Promise<Device>;
    clearAlertsAsync?(): Promise<void>;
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
  // "Show the subject". Absent when the installed app can't open one.
  preview?: PreviewChoice;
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
// How long to leave a server alone that doesn't know the key yet.
const later = 60 * 60 * 1000;
// The server said no. Without an answer the last one still counts.
const declined = (error: unknown) => hasStatus(error) && error.status >= 400 && error.status < 500 && error.status !== 429;

// Keep the registration private to this installation. Never infer opt-in from
// OS permission alone, especially when a second account uses this device.
export function createPushController({ native, read, save, consent, preview, uuid, now = Date.now }: Dependencies) {
  let owner: Owner | undefined;
  let state: PushState = 'off';
  let active: AbortController | undefined;
  let pending = Promise.resolve();
  let running: 'refresh' | 'on' | 'off' | undefined;
  let wants = false;
  // Android forgets its token in its own time. A new one waits for that.
  let leaving: Promise<unknown> = Promise.resolve();
  // What a sign-out is taking off this phone right now.
  let cleaning: Promise<void> | undefined;
  // Another workspace of this account sends alerts to this phone.
  let elsewhere = false;
  let subject: SubjectState = 'off';
  // Counts the changes to it. Only the last one decides.
  let wish = 0;
  // When the server last refused a registration for the key in it.
  let refused = -Infinity;
  // When the server last took each registration, by installation id. Only in
  // memory and only for this sign-in: a new session ends the rows of the old one.
  let posted = new Map<string, number>();
  let optingOut: Pick<Owner, 'userId' | 'workspaceId'> | undefined;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(fn => fn());
  const show = (value: PushState) => { state = value; changed(); };
  const setSubject = (value: SubjectState) => { subject = value; changed(); return ++wish; };
  const unregister = () => { leaving = native!.unregisterAsync().catch(() => {}); };
  // From here on nothing registers the account, and no key is made for it.
  function detach() {
    owner = undefined;
    active?.abort();
    running = undefined;
  }
  const store = (list: Registration[]) => save(list.length ? JSON.stringify(list) : null);

  // Never wait behind a permission dialog to sign out. Native cleanup can
  // finish independently, even if the connection is already gone.
  async function signOut(userId: string | null | undefined = owner?.userId, request = owner?.request) {
    void preview?.rest().catch(() => {});
    // A cold locked session has no bearer. Null explicitly requests local
    // device cleanup, with no fallback to a previously attached transport.
    if (!native || (userId !== null && (!userId || !request))) return;
    detach();
    // Delivered alerts and queued taps can outlive the registration in secure storage.
    const cleared = native.clearAlertsAsync?.().catch(() => {});
    pending = Promise.resolve();
    const control = new AbortController();
    const remove = async () => {
      const list = parse(await read());
      const gone = list.filter(row => userId === null || row.userId === userId);
      if (!gone.length || control.signal.aborted) return;
      unregister();
      // Logout revokes this session's registrations. Keep only the explicit
      // preference for this account and each workspace, never a reusable token.
      for (const previous of gone) {
        const { workspaceId } = previous;
        const disabled = previous.disabled || (optingOut?.userId === previous.userId && optingOut.workspaceId === workspaceId);
        await (disabled ? consent.clear(previous.userId, workspaceId) : consent.remember(previous.userId, workspaceId)).catch(() => {});
      }
      // Server deletion is scoped to the outgoing session. A later session
      // cannot retry it. Drop its device token even if the network is down.
      if (control.signal.aborted) return;
      await store(list.filter(row => !gone.includes(row))).catch(() => {});
      if (control.signal.aborted || userId === null || !request) return;
      await Promise.allSettled(gone.map(({ platform, token, installationId, workspaceId }) =>
        request('/devices', { method: 'DELETE', body: { platform, token, installationId, workspaceId }, signal: control.signal })));
    };
    const deadline = setTimeout(() => control.abort(), 1800);
    cleaning = Promise.race([Promise.allSettled([cleared, remove()]).then(() => {}), new Promise<void>(done =>
      control.signal.addEventListener('abort', () => done(), { once: true }))]).finally(() => {
      clearTimeout(deadline);
      cleaning = undefined;
    });
    await cleaning;
  }

  function run(action: 'refresh' | 'on' | 'off') {
    const account = owner;
    if (!account || !native) return Promise.resolve();
    if (running && (action === 'refresh' || action === running)) return pending;
    running = action;
    if (action !== 'refresh') {
      wants = action === 'on';
      optingOut = wants ? undefined : { userId: account.userId, workspaceId: account.workspaceId };
      show('busy');
    }
    // What was under way stops at its next step, once the server has answered.
    // Cut off, its request could still arrive after the one that follows.
    const control = new AbortController();
    active = control;
    const taken = posted;
    const current = () => owner === account && active === control && !control.signal.aborted;
    const update = (value: PushState) => { if (current()) show(value); };
    // What it says when this fails.
    let lost: PushState | undefined = action === 'off' ? 'retryOff' : 'error';
    const send = async (method: 'POST' | 'DELETE', registration: Registration, key?: PreviewKey) => {
      const { platform, token, installationId, workspaceId } = registration;
      // The icon counts the open workspace only.
      const capabilities = native.capabilities?.filter(name => name === 'badge' ? registration.badge : name !== 'preview' || key);
      const timeout = setTimeout(() => control.abort(), 10000);
      try {
        const result = await account.request<{ user: { id: string }; workspaceId: string; ready: boolean }>('/devices', {
          // A removal needs no access to the workspace. It may be gone by now.
          ...(method === 'POST' ? { workspaceId } : {}),
          method, signal: control.signal, body: { platform, token, installationId, workspaceId,
            ...(method === 'POST' && capabilities?.length ? { capabilities } : {}), ...(key ? { previewKey: key.key } : {}) },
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
        if (!current()) return;
        if (!list.some(row => row.userId === account.userId && !row.disabled)) {
          unregister();
          void preview?.rest().catch(() => {});
        }
        if (!current()) return;
        await send('DELETE', previous);
        if (current()) await drop(previous.workspaceId);
      };
      const previewKey = async () => now() - refused < later ? undefined : preview?.key(account.userId).catch(() => undefined);
      const post = async (registration: Registration) => {
        let key = await previewKey();
        if (!current()) return false;
        let ready: boolean;
        try { ready = await send('POST', registration, key); }
        catch (error) {
          // A server from before this build refuses everything for a field it doesn't know.
          if (!key || !hasStatus(error) || error.status !== 400 || !current()) throw error;
          refused = now();
          key = undefined;
          ready = await send('POST', registration);
        }
        const next: Registration = { ...registration, unsent: !ready || undefined, preview: ready ? key?.id : undefined };
        if (current() && (next.unsent !== registration.unsent || next.preview !== registration.preview)) await put(next);
        return ready;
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
            await leaving;
            if (!current()) return;
            device ??= await native.registerAsync();
            if (!current()) return;
            const key = await previewKey();
            if (!current() || !device.token) return;
            if (saved?.token === device.token && saved.platform === device.platform && saved.badge === false && saved.preview === key?.id &&
                now() - (taken.get(saved.installationId) ?? -Infinity) < renewal) continue;
            const next: Registration = { platform: device.platform, token: device.token, installationId: saved?.installationId ?? uuid(),
              userId: account.userId, workspaceId, badge: false, preview: saved?.preview, unsent: !saved || saved.unsent || undefined };
            await put(next);
            if (back && current()) await consent.clear(account.userId, workspaceId);
            if (current() && await post(next)) taken.set(next.installationId, now());
          } catch (error) {
            if (error instanceof WorkspaceUnavailable && error.workspaceId === workspaceId && current()) await drop(workspaceId).catch(() => {});
          }
        }
        if (current() && elsewhere !== following()) { elsewhere = !elsewhere; changed(); }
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
        elsewhere = false;
        setSubject('off');
        update('denied');
        await preview?.forget().catch(() => {});
        await disable().catch(() => {});
        for (const row of list.filter(row => row.userId === account.userId && row !== find(account.workspaceId)))
          if (current()) await remove(row).catch(() => {});
        for (const workspaceId of account.others) if (current()) await consent.clear(account.userId, workspaceId).catch(() => {});
        return;
      }
      if (permission === 'unavailable') { update('unavailable'); return; }
      if (action === 'refresh' && ((!mine && !returning) || permission !== 'authorized')) {
        update('off');
        if (permission === 'authorized') await follow();
        return;
      }
      // The server took it before. A check that gets no answer changes nothing.
      const accepted = action === 'refresh' && !!mine && !mine.unsent;
      if (accepted) { update('on'); lost = undefined; }
      try {
        await leaving;
        if (!current()) return;
        device = await native.registerAsync();
      } catch {
        if (accepted) return;
        const status = await native.statusAsync();
        update(status === 'denied' || status === 'unavailable' ? status : 'error');
        return;
      }
      if (!current() || !device.token || !['ios', 'android'].includes(device.platform)) throw Error('Unavailable');
      const registration: Registration = {
        platform: device.platform, token: device.token, installationId: mine?.installationId ?? uuid(),
        userId: account.userId, workspaceId: account.workspaceId, badge: true, preview: mine?.preview, unsent: !accepted || undefined,
      };
      // Turning alerts on hands the phone to this account.
      list = list.filter(row => row.userId === account.userId);
      // Save the intent before transmitting so a lost response can be reconciled.
      await put(registration);
      // A fresh registration now owns the preference. A different account
      // enabling alerts on this phone also replaces the last signed-out owner.
      if (current() && (returning || action === 'on')) await consent.clear(account.userId, account.workspaceId);
      if (current() && action === 'on') await preview?.only(account.userId).catch(() => {});
      try { if (current()) update(await post(registration) ? 'on' : 'waiting'); }
      catch (error) {
        if (accepted && declined(error)) {
          lost = 'error';
          if (current()) await put({ ...registration, unsent: true });
        }
        throw error;
      }
      await follow();
    };
    const job = pending.then(work).catch(() => {
      if (owner === account && active === control && lost) show(lost);
    }).finally(() => {
      if (active === control) running = undefined;
    });
    pending = job;
    return job;
  }

  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    snapshot: () => state,
    // What the last tap asked for, while that is under way.
    wants: () => wants,
    // True while a workspace that isn't open sends alerts to this phone.
    elsewhere: () => elsewhere,
    // Undefined when the installed app can't show one.
    subject: () => native && preview ? subject : undefined,
    attach(userId: string, workspaceId: string, request: Owner['request'], others: readonly string[] = []) {
      const account = { userId, workspaceId, request, others };
      owner = account;
      elsewhere = false;
      show(native ? 'off' : 'unavailable');
      const asked = wish;
      void preview?.chosen(userId).then(chosen => {
        if (owner === account && asked === wish) setSubject(chosen ? 'on' : 'off');
      }, () => {});
      void run('refresh');
      return () => { if (owner === account) detach(); };
    },
    refresh: () => run('refresh'),
    enable: () => run('on'),
    disable: () => run('off'),
    // Moves at once. The server hears of it when it can.
    async showSubject(on: boolean) {
      const account = owner;
      if (!account || !preview) return;
      const asked = setSubject(on ? 'on' : 'off');
      const kept = await preview.choose(account.userId, on).catch(() => false);
      if (owner !== account || asked !== wish) return;
      if (!kept) { setSubject(on ? 'error' : 'retryOff'); return; }
      refused = -Infinity;
      await pending;
      if (owner === account) await run('refresh');
    },
    signOut,
    // The session ended, also when the server ended it and nobody signed out:
    // then what it left on this phone goes here, notifications included.
    // A late answer for the old one only reaches the map it started with.
    sessionEnded() {
      detach();
      posted = new Map();
      subject = 'off';
      return cleaning ?? signOut(null);
    },
  };
}
