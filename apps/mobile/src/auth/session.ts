import type { ReadSummary } from '../attention/account.ts';
import { NotAsked } from './accountTransport.ts';
import { AuthError, InvalidSession, Refused, type Session } from './api.ts';
import type { localAuth } from './localAuth.ts';

export type Saved = Pick<Session, 'refresh' | 'id'> & { lock: boolean; verifyDecisions?: true; apple?: true };
export type Provider = 'google' | 'github' | 'apple';
type Method = Provider | 'password' | 'development';
type Start = (exchanging: () => void) => Promise<Session | null>;
type State = {
  /** The provider sheet returned. Neither an identity nor a successful sign-in yet. */
  exchanging?: true;
  submittingMethod: Method | null;
  status: 'restoring' | 'signedOut' | 'submitting' | 'locked' | 'unlocking' | 'signedIn' | 'offline' | 'signingOut';
  userId: string | null;
  email: string | null;
  error: string | null;
  /** The server said no to the password. False when it couldn't be asked. */
  refused: boolean;
  lockEnabled: boolean;
  verifyDecisions: boolean;
  freshSignIn: boolean;
  newAccount: boolean;
  /** Locked because the app is not in front. Whether that needs an unlock is known on return. */
  away: boolean;
  /** Back so soon that no unlock was asked. */
  resumed: boolean;
};
export type SessionStatus = State['status'];
export type Device = {
  load(): Promise<Saved | null>;
  save(session: Saved): Promise<void>;
  remove(): Promise<void>;
  verify(): Promise<boolean>;
  /** Whether the phone has something of theirs to show before the server has answered. */
  known?(id: string): Promise<boolean>;
};

const initial: State = { submittingMethod: null, status: 'restoring', userId: null, email: null, error: null, refused: false, lockEnabled: false, verifyDecisions: false, freshSignIn: false, newAccount: false, away: false, resumed: false };
const unavailable = 'Couldn’t reach MCPEmails. Check your connection and try again.';
function storageError(error: unknown) {
  // Expo wraps errSecMissingEntitlement in ERR_KEY_CHAIN. Unlocking cannot
  // repair signing errors. Never show the raw exception or keychain values.
  if (error instanceof Error && 'code' in error && error.code === 'ERR_KEY_CHAIN' &&
      /entitlement|-34018/i.test(error.message)) {
    return 'MCPEmails can’t keep you signed in on this phone. Update the app or contact support.';
  }
  return 'Unlock your phone and try again.';
}

export function createSession(api: typeof localAuth, device: Device, read?: ReadSummary, bootstrap?: () => Promise<Session>) {
  // A provisioned account can wait for an explicit button tap without opening
  // a personal session. Automatic launch still calls retry() for quiet restore.
  let state: State = bootstrap ? { ...initial, status: 'signedOut' } : initial;
  let active: Session | null = null;
  let busy = false;
  let renewal: Promise<void> | null = null;
  let asking: ReturnType<typeof ask> | null = null;
  /** Goes up when a session ends. What was asked for the one before no longer counts. */
  let ended = 0;
  let requireVerification = false;
  let apple = false;
  /** The lock as the saved record has it, or is about to. */
  let recorded = false;
  let persistence = Promise.resolve();
  function write(session: Session, lock = recorded) {
    recorded = lock;
    const record: Saved = { id: session.id, refresh: session.refresh, lock,
      ...(apple ? { apple: true } : {}),
      ...(requireVerification ? { verifyDecisions: true } : {}) };
    const saving = persistence.then(() => device.save(record));
    persistence = saving.catch(() => {});
    return saving;
  }
  async function remove() {
    ended++;
    requireVerification = false;
    await persistence;
    await device.remove();
  }
  let relock = false;
  let logout: { done: Promise<void>; resolve: () => void; access?: string; cleanup?: Promise<void> } | null = null;
  let graceAllowed = false;
  let backgroundAt: number | null = null;
  let steadyAt: number | undefined;
  const listeners = new Set<() => void>();
  function update(status: State['status'], error: string | null = null, lock = state.lockEnabled,
    submittingMethod: Method | null = null, refused = false) {
    // Once sign-out is requested no earlier operation can expose the account.
    if (logout && status !== 'signingOut') return;
    // Only interactive authentication transitions directly from submitting.
    // This event never enters storage, even if the app closes before consumption.
    const freshSignIn = state.status === 'submitting' && status === 'signedIn' && backgroundAt === null;
    const account = status === 'signedIn' ? active : null;
    state = { status, verifyDecisions: requireVerification, submittingMethod, error, refused, freshSignIn, lockEnabled: lock,
      away: status === 'locked' && backgroundAt !== null,
      resumed: status === 'signedIn' && (state.status === 'locked' || state.status === 'signedIn' && state.resumed),
      newAccount: state.status === 'submitting' && account?.newAccount === true,
      email: account?.email ?? null, userId: account?.id ?? null };
    listeners.forEach(listener => listener());
  }

  // All secure-store and token rotation operations share a single writer.
  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    relock = false;
    try {
      await action();
    } catch (error) {
      active = null;
      update('offline', storageError(error));
    } finally {
      if (logout) await finishLogout(logout);
      else busy = false;
    }
  }

  async function finishLogout(request: NonNullable<typeof logout>) {
    if (active) request.access = active.access;
    active = null;
    const renewing = asking;
    let removed = false;
    // A locked account has no bearer. Local removal is the expected outcome.
    let message: string | null = null;
    try {
      await remove();
      removed = true;
      // The token from before may have expired. The one that is on its way can end the session.
      const renewed = await renewing;
      if (renewed && 'session' in renewed) request.access = renewed.session.access;
      await request.cleanup;
      if (request.access) await api.revoke(request.access);
    } catch (error) {
      message = !removed ? storageError(error) : error instanceof InvalidSession ? error.message :
        'You’re signed out on this phone, but we couldn’t confirm it everywhere. Check Security on the web.';
    } finally {
      logout = null;
      busy = false;
      if (removed) update('signedOut', message, false);
      else update('offline', message);
      request.resolve();
    }
  }

  function signOut(disconnect?: (id: string, access: string) => Promise<void>, disconnectLocal?: () => Promise<void>) {
    if (logout) return logout.done;
    let resolve!: () => void;
    const done = new Promise<void>(complete => { resolve = complete; });
    logout = { done, resolve, access: active?.access };
    // Immediately block all reads, writes and notification actions. The sole
    // exception is unregistering push using the captured session, in parallel
    // with secure removal, before the bearer is revoked. An account that was
    // opened without the server has no bearer yet.
    const account = active;
    if (disconnect && account?.access) {
      logout.cleanup = Promise.resolve().then(() => disconnect(account.id, account.access)).catch(() => {});
    } else if (disconnectLocal) {
      logout.cleanup = Promise.resolve().then(disconnectLocal).catch(() => {});
    }
    update('signingOut');
    // A pending writer drains this request before releasing the lock.
    if (!busy) {
      busy = true;
      void finishLogout(logout);
    }
    return done;
  }

  async function persist(session: Session, lock: boolean) {
    if (logout) {
      active = session;
      return;
    }
    await write(session, lock);
    open(session, lock);
  }

  function open(session: Session, lock: boolean) {
    const locked = lock && (relock || backgroundAt !== null);
    active = locked ? null : session;
    update(locked ? 'locked' : 'signedIn', null, lock);
  }

  /** The open session with another setting. A token that came in during the write stays. */
  async function resave(session: Session, lock: boolean) {
    await write(session, lock);
    if (active) open(active, lock);
  }

  async function restore(allowUnlock = false) {
    const saved = await device.load();
    if (!saved && bootstrap) {
      try {
        await persist(await bootstrap(), false);
      } catch {
        active = null;
        update('offline', 'Check your connection and try again.');
      }
      return;
    }
    if (!saved) return update('signedOut', null, false);
    apple = saved.apple === true;
    if (saved.lock) {
      if (!allowUnlock || backgroundAt !== null) return update('locked', null, true);
      update('unlocking', null, true);
      if (!await device.verify()) return update('locked', 'Unlock to continue or sign out.');
    }
    if (saved.verifyDecisions !== undefined && saved.verifyDecisions !== true) throw new Error('Invalid saved preference');
    requireVerification = saved.verifyDecisions === true;
    if (saved.lock) update('restoring', null, true);
    if (!await device.known?.(saved.id).catch(() => false)) return rotate(saved);
    recorded = saved.lock;
    const session = { id: saved.id, email: '', access: '', refresh: saved.refresh, expiresAt: 0 };
    if (logout) { active = session; return; }
    // The phone opens with what it has. The server is asked behind it, and nothing is sent before it has answered.
    open(session, saved.lock);
    void renew();
  }

  /** Undefined: no answer, which says nothing about the session. */
  async function ask({ id, refresh }: Session): Promise<{ session: Session } | { refused: string } | undefined> {
    try {
      const session = await api.refresh(refresh);
      return session.id === id ? { session } : { refused: 'Your account changed. Sign in again.' };
    } catch (error) {
      return error instanceof InvalidSession ? { refused: error.message } : undefined;
    }
  }

  /** A new token behind the open screens. Without an answer they stay as they are, and the next request asks again. */
  function renew(): Promise<void> {
    if (renewal || !active) return renewal ?? Promise.resolve();
    const { id } = active;
    const session = ended;
    asking = ask(active);
    renewal = asking.then(async answer => {
      if (!answer || session !== ended) return;
      if ('refused' in answer) {
        // Whoever has the writer now is followed by a request, which asks again.
        if (!busy) await run(async () => {
          active = null;
          await remove();
          update('signedOut', answer.refused, false);
        });
        return;
      }
      // A lock in between keeps it closed. Only the record gets the new token then.
      if (active?.id === id) active = answer.session;
      // The server still takes the token before this one, so a write that fails ends nothing.
      await write(answer.session).catch(() => {});
      if (session === ended) update(state.status, state.error);
    }).finally(() => { renewal = null; asking = null; });
    return renewal;
  }

  async function rotate(saved: Saved) {
    let session: Session;
    try {
      session = await api.refresh(saved.refresh);
      if (session.id !== saved.id) throw new InvalidSession('Your account changed. Sign in again.');
    } catch (error) {
      active = null;
      if (error instanceof InvalidSession) {
        await remove();
        return update('signedOut', error.message, false);
      }
      return update('offline', error instanceof AuthError ? error.message : unavailable);
    }
    await persist(session, saved.lock);
  }

  function authenticate(method: Method, start: Start) {
    return run(async () => {
      if (state.status !== 'signedOut') return;
      requireVerification = false;
      apple = method === 'apple';
      update('submitting', null, false, method);
      let session: Session | null;
      try {
        const attempt = state;
        session = await start(() => {
          if (state !== attempt || logout) return;
          state = { ...state, exchanging: true };
          listeners.forEach(listener => listener());
        });
        if (!session) return update('signedOut');
      } catch (error) {
        return update('signedOut', error instanceof AuthError ? error.message : unavailable,
          state.lockEnabled, null, error instanceof Refused);
      }
      await persist(session, false);
    });
  }

  return {
    // The native event has no subject. Store only the sign-in method marker,
    // not Apple's identifier, authorization code or identity token.
    appleRevoked(disconnect: () => Promise<void>) {
      if (state.status === 'signedOut' || state.status === 'signingOut') return;
      // Fail closed if a notification arrives before secure storage is read.
      if (apple || state.status === 'restoring') return disconnect();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot: () => state,
    publishApproval(userId: string, _workspaceId: string, write: (token: string) => boolean) {
      if (!active || logout || backgroundAt !== null || active.expiresAt <= Date.now() ||
          state.status !== 'signedIn' || state.lockEnabled || requireVerification || userId !== active.id) return false;
      return write(active.access);
    },
    /** Nothing is asked for a person who isn't there. `decidedBy` is the one exception: what that person already did in
     * the open app, such as approving, may still be told for as long as a return asks for no unlock. It is only ever
     * told for them: by now somebody else can be signed in, in the same workspace. */
    async account<T>(send: (id: string, token: string, current: () => boolean) => Promise<T>, decidedBy?: string) {
      const open = () => !!active && !logout && backgroundAt === null && state.status === 'signedIn' &&
        (decidedBy === undefined || decidedBy === active.id);
      const left = () => backgroundAt !== null && Date.now() >= backgroundAt && Date.now() - backgroundAt < 60_000;
      if (renewal) await renewal;
      if (open() && active!.expiresAt <= Date.now()) await renew();
      const snapshot = active;
      const current = () => !!snapshot && active === snapshot && !logout && snapshot.expiresAt > Date.now() && (open() ||
        decidedBy === snapshot.id && left() && (state.status === 'signedIn' || state.status === 'locked'));
      // Still open: only the server is missing.
      if (!snapshot || !current()) throw new NotAsked('Session unavailable', open());
      const data = await send(snapshot.id, snapshot.access, current);
      if (!current()) throw new Error('Session changed');
      return data;
    },
    async attention(signal: AbortSignal) {
      if (!read) return null;
      const current = active;
      const usable = () => current && current === active && !logout && backgroundAt === null &&
        !signal.aborted && current.expiresAt > Date.now() && state.status === 'signedIn';
      if (!current || !usable()) throw new Error('Session unavailable');
      const summary = await read(current.id, current.access, signal, () => !!usable());
      if (!usable()) throw new Error('Session changed');
      return summary;
    },
    lockForPreview() {
      if (state.status !== 'signedIn' || !state.lockEnabled) return;
      // Lock synchronously, even if a rotation is writing to secure storage.
      // The pending writer can still persist its new token but cannot reopen.
      relock = true;
      graceAllowed = false;
      active = null;
      update('locked');
    },
    consumeFreshSignIn() {
      if (!state.freshSignIn) return false;
      update('signedIn');
      return true;
    },
    retry: () => run(() => {
      update('restoring');
      return restore();
    }),
    signInDevelopment: () => bootstrap ? authenticate('development', bootstrap) : Promise.resolve(),
    signIn: (email: string, password: string, signupStartedAt?: number) =>
      authenticate('password', () => api.authenticate(false, email, password, signupStartedAt)),
    signUp: (email: string, password: string) => authenticate('password', () => api.authenticate(true, email, password)),
    signInWithProvider: (provider: Provider, start: Start) =>
      authenticate(provider, start),
    clearError: () => { if (state.error) update(state.status); },
    unlock: () => run(() => restore(true)),
    setVerifyDecisions: (enabled: boolean) => run(async () => {
      if (state.status !== 'signedIn' || !active || requireVerification === enabled || backgroundAt !== null) return;
      const { id } = active;
      if (!await device.verify()) return update(state.status, 'Couldn’t confirm it’s you. Nothing was changed.');
      if (logout || backgroundAt !== null || active?.id !== id || state.status !== 'signedIn') return;
      requireVerification = enabled;
      await resave(active, state.lockEnabled);
    }),
    setLockEnabled: (enabled: boolean) => run(async () => {
      if (state.status !== 'signedIn' || !active || state.lockEnabled === enabled) return;
      if (!await device.verify()) {
        return update(state.status, 'Couldn’t confirm it’s you. Nothing was changed.');
      }
      if (!active || state.status !== 'signedIn') return;
      await resave(active, enabled);
    }),
    signOut,
    /** Screens start listening. The app can come to the front before they do, and
     * the session outlives them, so a missed return is caught up here. */
    mount(now: number, inFront: boolean, automatic: boolean, steady?: number) {
      if (inFront) void this.foreground(now, steady);
      return automatic ? this.retry() : undefined;
    },
    /** `steady` is a clock nobody can set. It may stand still while the phone sleeps,
     * so a return is late when either clock says so. */
    background(now: number, steady?: number) {
      if (backgroundAt !== null) return;
      backgroundAt = now;
      steadyAt = steady;
      graceAllowed = state.status === 'signedIn' && !busy;
      if (state.status === 'signedIn' && state.lockEnabled) update('locked');
      else if (state.freshSignIn) update('signedIn');
    },
    foreground(now: number, steady?: number) {
      if (backgroundAt === null) return;
      const passed = now - backgroundAt;
      const away = passed < 0 || steady === undefined || steadyAt === undefined ? passed : Math.max(passed, steady - steadyAt);
      backgroundAt = null;
      if (busy) {
        // Even a writer paused inside secure storage must honor a long absence.
        if (away < 0 || away >= 60_000) relock = true;
        if (state.away) update(state.status, state.error);
        return;
      }
      if (!active || !['signedIn', 'locked'].includes(state.status)) {
        if (state.away) update(state.status, state.error);
        return;
      }
      if (graceAllowed && away >= 0 && away < 60_000) {
        update('signedIn');
        if (now >= active.expiresAt - 60_000) return renew();
      } else if (state.lockEnabled) {
        active = null;
        update('locked');
      } else {
        // Keep the existing route mounted. No account request may leave
        // before rotation revalidates this identity.
        active = { ...active, expiresAt: 0 };
        return renew();
      }
    },
    checkExpiry(now: number) {
      if (backgroundAt !== null || !active || state.status !== 'signedIn' || now < active.expiresAt - 60_000) return;
      // A foreground session already passed its device gate.
      return renew();
    },
  };
}
