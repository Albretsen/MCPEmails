import { localAuth } from '../src/auth/localAuth.ts';
/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import { NotAsked } from '../src/auth/accountTransport.ts';
import { createSession, type Saved } from '../src/auth/session.ts';
import { AuthError, InvalidSession, Refused } from '../src/auth/api.ts';

const hour = 3600_000;
const settle = () => new Promise(resolve => setImmediate(resolve));
const account = { id: '1', email: 'test@example.com', refresh: 'one', access: 'short', expiresAt: hour };

function setup(lock = false) {
  const f = {
    saved: { id: account.id, refresh: account.refresh, lock } as Saved | null,
    verified: true, rotations: 0, offline: false, revoked: false, known: false,
    api: {
      async authenticate() { return account; },
      async refresh(token: string) {
        f.rotations++;
        if (f.offline) throw new Error();
        if (f.revoked) throw new InvalidSession('Expired');
        return { ...account, refresh: token + 'x' };
      },
      async revoke() {
        if (f.offline) throw new Error();
        f.revoked = true;
      },
    },
    device: {
      async load() { return f.saved; },
      async save(value: Saved) { f.saved = value; },
      async remove() { f.saved = null; },
      async verify() { return f.verified; },
      async known() { return f.known; },
    },
  };
  return Object.assign(f, { controller: createSession(f.api, f.device) });
}

test('first launch, signup, one secure record, cold restore and local sign-out', async () => {
  const f = setup();
  f.saved = null;
  const c = f.controller;
  await c.retry();
  assert.equal(c.snapshot().status, 'signedOut');
  await c.signUp(account.email, 'discarded');
  assert.deepEqual(f.saved, { id: '1', refresh: 'one', lock: false });
  const next = createSession(f.api, f.device);
  await next.retry();
  assert.equal(next.snapshot().email, account.email);
  assert.equal(next.snapshot().userId, account.id);
  assert.equal(f.rotations, 1);
  await next.signOut();
  assert.equal(f.saved, null);
  assert.equal(f.revoked, true);
  assert.equal(next.snapshot().email, null);
  assert.equal(next.snapshot().userId, null);
  assert.equal(next.snapshot().error, null);
});

test('signing out from the lock screen is silent even after cancelled verification', async () => {
  const f = setup(true);
  const c = f.controller;
  await c.retry();
  f.verified = false;
  await c.unlock();
  assert.ok(c.snapshot().error);
  const messages: string[] = [];
  c.subscribe(() => { const { error } = c.snapshot(); if (error) messages.push(error); });
  const cleanup: string[] = [];
  await c.signOut(async () => { cleanup.push('remote'); }, async () => { cleanup.push('local'); });
  assert.deepEqual(cleanup, ['local']);
  assert.equal(f.rotations, 0);
  assert.equal(c.snapshot().status, 'signedOut');
  assert.deepEqual(messages, []);
  assert.equal(f.saved, null);
  assert.equal(f.rotations, 0);
  assert.equal(f.revoked, false);
});

test('missing Keychain entitlement stays closed without asking users to unlock or leaking details', async () => {
  const f = setup();
  const denied = async () => {
    throw Object.assign(new Error('A required entitlement is not present. private detail'), { code: 'ERR_KEY_CHAIN' });
  };
  f.device.load = denied;
  f.device.remove = denied;
  await f.controller.retry();
  const assertClosed = () => {
    const state = f.controller.snapshot();
    assert.equal(state.status, 'offline');
    assert.equal(state.userId, null);
    assert.match(state.error ?? '', /contact support/);
    assert.doesNotMatch(state.error ?? '', /unlock|private detail/i);
    assert.equal(f.rotations, 0);
  };
  assertClosed();
  await f.controller.signOut();
  assertClosed();
});

test('failed secure removal keeps the user on a recoverable screen until sign-out succeeds', async () => {
  const f = setup(true);
  await f.controller.retry();
  const remove = f.device.remove;
  f.device.remove = async () => { throw Error('internal'); };
  await f.controller.signOut();
  assert.equal(f.controller.snapshot().status, 'offline');
  assert.match(f.controller.snapshot().error ?? '', /Unlock your phone/);
  assert.ok(f.saved);
  f.device.remove = remove;
  await f.controller.signOut();
  assert.equal(f.controller.snapshot().status, 'signedOut');
  assert.equal(f.controller.snapshot().error, null);
  assert.equal(f.saved, null);
});

test('local gate precedes rotation, cancellation remains locked, duplicate unlock rotates once', async () => {
  const f = setup(true);
  const c = f.controller;
  await c.retry();
  assert.equal(c.snapshot().status, 'locked');
  f.verified = false;
  await c.unlock();
  assert.equal(c.snapshot().email, null);
  assert.equal(c.snapshot().userId, null);
  assert.equal(f.rotations, 0);
  f.verified = true;
  await Promise.all([c.unlock(), c.unlock()]);
  assert.equal(f.rotations, 1);
  assert.equal(c.snapshot().email, account.email);
  assert.equal(c.snapshot().userId, account.id);
});

test('brief absence tolerates context switching, long absence locks without bypass', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  await c.setLockEnabled(true);
  c.background(1);
  assert.equal(c.snapshot().email, null);
  await c.foreground(500);
  assert.equal(c.snapshot().email, account.email);
  c.background(1000);
  await c.foreground(61_000);
  c.background(62_000);
  await c.foreground(62_001);
  assert.equal(c.snapshot().status, 'locked');
  assert.equal(c.snapshot().email, null);
  await c.unlock();
  assert.equal(c.snapshot().status, 'signedIn');
});

/** A session that is still valid by the real clock, as account requests check it. */
function live(lock = false) {
  const f = setup(lock);
  f.api.refresh = async () => ({ ...account, expiresAt: Date.now() + hour });
  return f;
}

// On Android, Back closes the screens while the app process and its session live
// on. The app is in front again before the new screens listen, so no event comes.
test('screens opened again after Back can use the account', async () => {
  const f = live();
  const c = f.controller;
  const read = () => c.account(async id => id);
  await c.mount(0, true, true);
  assert.equal(await read(), account.id);
  c.background(1_000);
  await assert.rejects(read());
  await c.mount(5_000, true, true);
  assert.equal(c.snapshot().status, 'signedIn');
  assert.equal(await read(), account.id);
});

test('screens opened again after Back stay locked until the device check passes', async () => {
  for (const away of [5_000, 60_000]) {
    const f = live(true);
    const c = f.controller;
    await c.mount(0, true, true);
    await c.unlock();
    assert.equal(c.snapshot().status, 'signedIn');
    c.background(1_000);
    await c.mount(1_000 + away, true, true);
    assert.equal(c.snapshot().status, 'locked');
    await assert.rejects(c.account(async id => id));
    f.verified = false;
    await c.unlock();
    assert.equal(c.snapshot().status, 'locked');
    f.verified = true;
    await c.unlock();
    assert.equal(c.snapshot().status, 'signedIn');
    assert.equal(await c.account(async id => id), account.id);
  }
});

test('screens created in the background wait for the app to come to the front', async () => {
  const f = live(true);
  const c = f.controller;
  await c.mount(0, true, true);
  await c.unlock();
  c.background(1_000);
  await c.mount(2_000, false, true);
  await c.unlock();
  assert.equal(c.snapshot().status, 'locked');
  await c.foreground(70_000);
  assert.equal(c.snapshot().status, 'locked');
  await c.unlock();
  assert.equal(c.snapshot().status, 'signedIn');
});

test('offline restoration preserves token for retry, revocation clears it at renewal', async () => {
  const f = setup();
  f.offline = true;
  const c = f.controller;
  await c.retry();
  assert.equal(c.snapshot().status, 'offline');
  assert.equal(c.snapshot().email, null);
  assert.ok(f.saved);
  f.offline = false;
  await c.retry();
  assert.equal(c.snapshot().status, 'signedIn');
  f.revoked = true;
  await c.checkExpiry(hour - 60_000);
  assert.equal(c.snapshot().status, 'signedOut');
  assert.equal(f.saved, null);
});

test('with something on the phone the app opens without the server, and nothing is sent before it has answered', async () => {
  const f = setup();
  Object.assign(f, { known: true, offline: true });
  const c = f.controller;
  await c.retry();
  assert.deepEqual([c.snapshot().status, c.snapshot().userId, c.snapshot().error], ['signedIn', account.id, null]);
  let sent = 0;
  const send = async (_id: string, token: string) => { sent++; return token; };
  // Not a word about the session: only the server is missing.
  await assert.rejects(c.account(send), error => error instanceof NotAsked && error.offline);
  await c.checkExpiry(Date.now());
  assert.equal(c.snapshot().status, 'signedIn');
  assert.deepEqual([sent, f.saved?.refresh], [0, 'one']);
  f.offline = false;
  const { refresh } = f.api;
  f.api.refresh = async token => ({ ...await refresh(token), expiresAt: Date.now() + hour });
  assert.equal(await c.account(send), 'short');
  assert.deepEqual([sent, f.saved?.refresh, c.snapshot().email], [1, 'onex', account.email]);
  // Nothing on the phone: there is nothing to open with, so it says so as before.
  const empty = setup();
  empty.offline = true;
  await empty.controller.retry();
  assert.equal(empty.controller.snapshot().status, 'offline');
});

test('an account the server refuses closes also when it was open already, and leaves no record', async () => {
  const f = setup();
  Object.assign(f, { known: true, revoked: true });
  await f.controller.retry();
  await settle();
  assert.deepEqual([f.controller.snapshot().status, f.controller.snapshot().error, f.saved], ['signedOut', 'Expired', null]);
  const other = setup();
  other.known = true;
  other.saved!.id = 'somebody else';
  await other.controller.retry();
  await settle();
  assert.deepEqual([other.controller.snapshot().status, other.saved], ['signedOut', null]);
});

test('what is on the phone is not asked for before the unlock', async () => {
  const f = setup(true);
  Object.assign(f, { known: true, offline: true, verified: false });
  let asked = 0;
  f.device.known = async () => { asked++; return true; };
  await f.controller.retry();
  await f.controller.unlock();
  assert.deepEqual([f.controller.snapshot().status, asked], ['locked', 0]);
  f.verified = true;
  await f.controller.unlock();
  assert.deepEqual([f.controller.snapshot().status, asked], ['signedIn', 1]);
  // Out of the app for long, still without a connection: locked, and open again after an unlock.
  f.controller.background(0);
  void f.controller.foreground(61_000);
  assert.equal(f.controller.snapshot().status, 'locked');
  await f.controller.unlock();
  assert.equal(f.controller.snapshot().status, 'signedIn');
});

test('a renewal without an answer leaves an open account open', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  f.offline = true;
  await c.checkExpiry(hour - 60_000);
  assert.deepEqual([c.snapshot().status, c.snapshot().error], ['signedIn', null]);
  c.background(0);
  await c.foreground(61_000);
  assert.equal(c.snapshot().status, 'signedIn');
  await assert.rejects(c.account(async () => assert.fail('nothing may be sent')), NotAsked);
  assert.equal(f.saved?.refresh, 'onex');
});

test('a setting changed during a renewal, and the token of that renewal, both stay', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  let answer = () => {};
  const { refresh } = f.api;
  f.api.refresh = async token => { await new Promise<void>(resolve => { answer = resolve; }); return refresh(token); };
  const renewing = c.checkExpiry(hour - 60_000);
  await c.setLockEnabled(true);
  assert.deepEqual([f.saved?.lock, f.saved?.refresh], [true, 'onex']);
  answer();
  await renewing;
  assert.deepEqual([f.saved?.lock, f.saved?.refresh, c.snapshot().lockEnabled], [true, 'onexx', true]);
});

test('signing out during a renewal ends the session the server just made', async () => {
  const f = setup();
  Object.assign(f, { known: true });
  let answer = () => {};
  f.api.refresh = async () => { await new Promise<void>(resolve => { answer = resolve; }); return { ...account, access: 'newest' }; };
  const ended: string[] = [];
  f.api.revoke = async (access?: string) => { ended.push(access!); };
  await f.controller.retry();
  const leaving = f.controller.signOut();
  assert.equal(f.controller.snapshot().status, 'signingOut');
  await settle();
  // Gone from the phone at once, whatever the server does.
  assert.equal(f.saved, null);
  answer();
  await leaving;
  assert.deepEqual([ended, f.saved, f.controller.snapshot().status], [['newest'], null, 'signedOut']);
});

test('offline logout always removes local record and reports incomplete revocation', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  f.offline = true;
  await c.signOut();
  assert.equal(f.saved, null);
  assert.ok(c.snapshot().error);
});

test('wrong identity and failed secure storage never show a session', async () => {
  const f = setup();
  f.saved!.id = 'other';
  await f.controller.retry();
  assert.equal(f.saved, null);
  f.device.save = async () => { throw new Error(); };
  await f.controller.signIn(account.email, 'discarded');
  assert.equal(f.controller.snapshot().email, null);
  assert.equal(f.controller.snapshot().status, 'offline');
});

test('development transport refuses non-fixture addresses before any request', async () => {
  await assert.rejects(localAuth.authenticate(false, 'other@example.org', ''), /@example.com/);
});

function pause() {
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  return { waiting, resume };
}

test('late refresh cannot reveal a locked account after a long background interval', async () => {
  const f = setup(true);
  const c = f.controller;
  await c.unlock();
  const gate = pause();
  const refresh = f.api.refresh;
  f.api.refresh = async token => {
    await gate.waiting;
    return refresh(token);
  };
  const pending = c.checkExpiry(hour);
  c.background(hour);
  await c.foreground(hour + 60_001);
  gate.resume();
  await pending;
  assert.equal(c.snapshot().status, 'locked');
  assert.equal(c.snapshot().email, null);
  assert.equal(f.saved?.refresh, 'onexx');
  f.verified = false;
  await c.unlock();
  assert.equal(c.snapshot().status, 'locked');
  f.verified = true;
  await c.unlock();
  assert.equal(c.snapshot().email, account.email);
});

for (const failed of [false, true]) {
  test('sign-out wins over a pending ' + (failed ? 'failed' : 'successful') + ' refresh', async () => {
    const f = setup();
    const c = f.controller;
    await c.retry();
    const gate = pause();
    const refresh = f.api.refresh;
    f.api.refresh = async token => {
      await gate.waiting;
      if (failed) throw new Error();
      return refresh(token);
    };
    const pending = c.checkExpiry(hour);
    const statuses: string[] = [];
    c.subscribe(() => statuses.push(c.snapshot().status));
    const done = c.signOut();
    assert.equal(c.snapshot().status, 'signingOut');
    assert.equal(c.snapshot().email, null);
    assert.equal(c.signOut(), done);
    gate.resume();
    await Promise.all([pending, done]);
    assert.deepEqual(statuses, ['signingOut', 'signedOut']);
    assert.equal(f.saved, null);
    assert.equal(f.revoked, true);
  });
}

test('sign-out while saving a rotated token waits for storage then removes the record', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  const gate = pause();
  const started = pause();
  f.device.save = async saved => {
    started.resume();
    await gate.waiting;
    f.saved = saved;
  };
  const pending = c.checkExpiry(hour);
  await started.waiting;
  const done = c.signOut();
  gate.resume();
  await Promise.all([pending, done]);
  assert.equal(f.saved, null);
  assert.equal(c.snapshot().status, 'signedOut');
  await c.retry();
  assert.equal(c.snapshot().status, 'signedOut');
});

test('awaiting sign-out releases the writer for immediate account switching', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  await c.signOut();
  f.api.authenticate = async () => ({ ...account, email: 'switch@example.com', id: '2' });
  await c.signIn('switch@example.com', 'discarded');
  assert.equal(c.snapshot().email, 'switch@example.com');
  assert.equal(f.saved?.id, '2');
});

test('cancelled provider login returns to sign-in with no record or error', async () => {
  const f = setup();
  f.saved = null;
  await f.controller.retry();
  const pending = f.controller.signInWithProvider('google', async () => null);
  assert.equal(f.controller.snapshot().status, 'submitting');
  await pending;
  assert.equal(f.controller.snapshot().status, 'signedOut');
  assert.equal(f.controller.snapshot().error, null);
  assert.equal(f.saved, null);
});

test('interactive sign-in emits one consumable success per password or provider login', async () => {
  const f = setup();
  const c = f.controller;
  f.saved = null;
  await c.retry();
  for (const submit of [
    () => c.signIn(account.email, 'discarded'),
    () => c.signInWithProvider('google', async () => account),
  ]) {
    await submit();
    assert.equal(c.snapshot().freshSignIn, true);
    assert.equal(c.consumeFreshSignIn(), true);
    assert.equal(c.consumeFreshSignIn(), false);
    assert.equal(c.snapshot().freshSignIn, false);
    assert.equal(c.snapshot().email, account.email);
    await c.signOut();
  }
});

test('restoration, device unlock, lock preference and renewal never emit a sign-in event', async () => {
  const c = setup(true).controller;
  const events: string[] = [];
  c.subscribe(() => {
    if (c.snapshot().freshSignIn) events.push(c.snapshot().status);
  });
  await c.retry();
  await c.unlock();
  await c.checkExpiry(hour);
  await c.setLockEnabled(false);
  await c.retry();
  assert.equal(c.snapshot().status, 'signedIn');
  assert.deepEqual(events, []);
});

test('backgrounding discards unconsumed events, including a late login result', async () => {
  const f = setup();
  const c = f.controller;
  f.saved = null;
  await c.retry();
  await c.signIn(account.email, 'discarded');
  assert.equal(c.snapshot().freshSignIn, true);
  c.background(10);
  assert.equal(c.consumeFreshSignIn(), false);
  await c.foreground(20);
  assert.equal(c.consumeFreshSignIn(), false);
  await c.signOut();
  const pending = c.signInWithProvider('google', async () => account);
  c.background(30);
  await pending;
  assert.equal(c.consumeFreshSignIn(), false);
});

test('one provider owns submission until cancellation, failure or success', async () => {
  const f = setup();
  f.saved = null;
  const c = f.controller;
  await c.retry();
  const gate = pause();
  const pending = c.signInWithProvider('github', async () => {
    await gate.waiting;
    return null;
  });
  await c.signInWithProvider('apple', async () => account);
  c.clearError();
  assert.equal(c.snapshot().submittingMethod, 'github');
  gate.resume();
  await pending;
  assert.equal(c.snapshot().submittingMethod, null);
  assert.equal(c.snapshot().error, null);
  assert.equal(f.saved, null);

  const failed = c.signInWithProvider('apple', async () => { throw new InvalidSession('Denied'); });
  assert.equal(c.snapshot().submittingMethod, 'apple');
  await failed;
  assert.equal(c.snapshot().submittingMethod, null);
  assert.equal(c.snapshot().error, 'Denied');
  assert.equal(c.snapshot().freshSignIn, false);

  const login = c.signInWithProvider('github', async () => account);
  assert.equal(c.snapshot().submittingMethod, 'github');
  await login;
  assert.equal(c.snapshot().submittingMethod, null);
  assert.equal(c.consumeFreshSignIn(), true);
  assert.equal(c.consumeFreshSignIn(), false);
});

test('fresh account cue is private to interactive sign-in and never saved or restored', async () => {
  const f = setup();
  f.saved = null;
  await f.controller.retry();
  await f.controller.signInWithProvider('google', async () => ({ ...account, newAccount: true }));
  assert.equal(f.controller.snapshot().newAccount, true);
  assert.deepEqual(f.saved, { id: account.id, refresh: account.refresh, lock: false });
  f.controller.consumeFreshSignIn();
  assert.equal(f.controller.snapshot().newAccount, false);
  const next = createSession(f.api, f.device);
  await next.retry();
  assert.equal(next.snapshot().newAccount, false);
});

test('account cue is visible at the first signed-in snapshot and cleared on immediate sign-out', async () => {
  const f = setup();
  f.saved = null;
  await f.controller.retry();
  const seen: boolean[] = [];
  const remove = f.controller.subscribe(() => {
    if (f.controller.snapshot().status === 'signedIn') seen.push(f.controller.snapshot().newAccount);
  });
  await f.controller.signInWithProvider('apple', async () => ({ ...account, newAccount: true }));
  assert.deepEqual(seen, [true]);
  await f.controller.signOut();
  assert.equal(f.controller.snapshot().newAccount, false);
  await f.controller.signIn(account.email, 'test');
  assert.deepEqual(seen, [true, false]);
  remove();
});

test('a paired login tap submits once and produces the normal one-shot arrival event', async () => {
  const f = setup();
  f.saved = null;
  let starts = 0;
  const c = createSession(f.api, f.device, undefined, async () => { starts++; return account; });
  assert.equal(c.snapshot().status, 'signedOut');
  const tap = c.signInDevelopment();
  assert.equal(c.snapshot().status, 'submitting');
  assert.equal(c.snapshot().submittingMethod, 'development');
  await Promise.all([tap, c.signInDevelopment()]);
  assert.equal(starts, 1);
  assert.equal(c.snapshot().status, 'signedIn');
  assert.equal(c.consumeFreshSignIn(), true);
  assert.equal(c.consumeFreshSignIn(), false);
  await c.retry();
  assert.equal(c.consumeFreshSignIn(), false);
  await c.signOut();
  await c.signInDevelopment();
  assert.equal(c.consumeFreshSignIn(), true);
});

test('automatic development startup stays quiet and regular sessions cannot use the shortcut', async () => {
  const f = setup();
  f.saved = null;
  await f.controller.retry();
  await f.controller.signInDevelopment();
  assert.equal(f.controller.snapshot().status, 'signedOut');
  const c = createSession(f.api, f.device, undefined, async () => account);
  await c.retry();
  assert.equal(c.snapshot().status, 'signedIn');
  assert.equal(c.consumeFreshSignIn(), false);
});

test('failed or backgrounded paired logins do not celebrate', async () => {
  const f = setup();
  f.saved = null;
  let fail = true;
  const c = createSession(f.api, f.device, undefined, async () => {
    if (fail) throw new Error('private');
    return account;
  });
  await c.signInDevelopment();
  assert.equal(c.snapshot().status, 'signedOut');
  assert.notEqual(c.snapshot().error, 'private');
  assert.equal(c.consumeFreshSignIn(), false);
  fail = false;
  const tap = c.signInDevelopment();
  c.background(1);
  await tap;
  assert.equal(c.snapshot().status, 'signedIn');
  assert.equal(c.consumeFreshSignIn(), false);
  await c.foreground(2);
  assert.equal(c.consumeFreshSignIn(), false);
});

test('unlocked resume keeps the same route while requests wait for renewed credentials', async () => {
  const f = setup();
  const c = f.controller;
  f.api.refresh = async () => ({ ...account, expiresAt: Date.now() + hour });
  await c.retry();
  const renewed = Promise.withResolvers<typeof account>();
  f.api.refresh = () => renewed.promise;
  const transitions: string[] = [];
  c.subscribe(() => transitions.push(c.snapshot().status));
  c.background(0);
  const refresh = c.foreground(120000);
  let sent = false;
  const pending = c.account(async (_id, access) => { sent = true; return access; });
  assert.equal(sent, false);
  assert.equal(c.snapshot().status, 'signedIn');
  renewed.resolve({ ...account, expiresAt: Date.now() + hour, access: 'rotated' });
  await refresh;
  assert.equal(await pending, 'rotated');
  assert.deepEqual(transitions, ['signedIn']);
});

test('an invalidated session cannot issue a request queued during resume', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  f.revoked = true;
  c.background(1);
  const refresh = c.foreground(65000);
  await assert.rejects(c.account(async () => assert.fail('must not send')), /unavailable/);
  await refresh;
  assert.equal(c.snapshot().status, 'signedOut');
  assert.equal(f.saved, null);
});

test('device-only decision protection defaults off, restores, survives rotation and is independent of lock', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  assert.equal(c.snapshot().verifyDecisions, false);
  await c.setVerifyDecisions(true);
  assert.equal(f.saved?.verifyDecisions, true);
  assert.equal(c.snapshot().lockEnabled, false);
  await c.setLockEnabled(true);
  await c.setLockEnabled(false);
  await c.checkExpiry(hour);
  const next = createSession(f.api, f.device);
  await next.retry();
  assert.equal(next.snapshot().verifyDecisions, true);
  f.verified = false;
  await next.setVerifyDecisions(false);
  assert.equal(next.snapshot().verifyDecisions, true);
  f.verified = true;
  await next.setVerifyDecisions(false);
  assert.equal(next.snapshot().verifyDecisions, false);
  assert.equal(next.snapshot().lockEnabled, false);
});

test('old count previews never enter state and are discarded on secure rotation', async () => {
  const f = setup(true);
  Object.assign(f.saved!, { preview: { user: account.id, approvals: 2, problems: 1 } });
  const c = f.controller;
  const phases: string[] = [];
  c.subscribe(() => {
    assert.ok(!('preview' in c.snapshot()));
    phases.push(c.snapshot().status);
  });
  await c.retry();
  await c.unlock();
  assert.deepEqual(phases, ['restoring', 'locked', 'unlocking', 'restoring', 'signedIn']);
  assert.deepEqual(f.saved, { id: account.id, refresh: 'onex', lock: true });
});

test('sign-out hides the account immediately while push disconnect and secure removal run together', async () => {
  const f = setup();
  const c = f.controller;
  await c.retry();
  const disconnect = Promise.withResolvers<void>();
  let disconnected = false;
  const done = c.signOut(async (id, access) => {
    disconnected = id === account.id && access === account.access;
    await disconnect.promise;
  });
  assert.equal(c.snapshot().status, 'signingOut');
  assert.equal(c.snapshot().userId, null);
  assert.equal(c.signOut(), done);
  await assert.rejects(c.account(async () => assert.fail('access after sign out')), /unavailable/);
  assert.equal(disconnected, true);
  assert.equal(f.saved, null);
  assert.equal(f.revoked, false);
  disconnect.resolve();
  await done;
  assert.equal(f.revoked, true);
  assert.equal(c.snapshot().status, 'signedOut');
});

test('push cleanup errors cannot prevent logout or bearer revocation', async () => {
  const f = setup();
  await f.controller.retry();
  await f.controller.signOut(async () => { throw Error('offline'); });
  assert.equal(f.saved, null);
  assert.equal(f.revoked, true);
  assert.equal(f.controller.snapshot().status, 'signedOut');
});

test('Apple revocation signs out the restored session and removes push before reuse', async () => {
  const f = setup();
  f.saved = null;
  await f.controller.retry();
  await f.controller.signInWithProvider('apple', async () => account);
  const c = createSession(f.api, f.device);
  await c.retry();
  let removed = false;
  const done = c.appleRevoked(() => c.signOut(async () => { removed = true; }));
  assert.equal(c.snapshot().status, 'signingOut');
  await done;
  assert.equal(c.snapshot().status, 'signedOut');
  assert.equal(f.saved, null);
  assert.ok(removed && f.revoked);
  await c.signIn(account.email, 'password');
  await c.appleRevoked(() => c.signOut());
  assert.equal(c.snapshot().status, 'signedIn');
});

test('Apple revocation clears a locked credential without unlocking', async () => {
  const f = setup(true);
  f.saved!.apple = true;
  await f.controller.retry();
  assert.equal(f.controller.snapshot().status, 'locked');
  await f.controller.appleRevoked(() => f.controller.signOut());
  assert.equal(f.saved, null);
  assert.equal(f.controller.snapshot().status, 'signedOut');
});

test('logout clears local state and preserves real revocation warnings after access loss', async () => {
  for (const banned of [true, false]) {
    const f = setup();
    await f.controller.retry();
    f.api.revoke = async () => {
      if (banned) throw new InvalidSession('This account can’t be used anymore.');
      throw new Error('offline');
    };
    await f.controller.signOut();
    assert.equal(f.saved, null);
    assert.equal(f.controller.snapshot().status, 'signedOut');
    assert.match(f.controller.snapshot().error ?? '', banned ? /can’t be used anymore/ : /signed out on this phone, but we couldn’t confirm it/);
  }
});

test('what was decided in the open app is still told just after it was left, and nothing else is', async () => {
  for (const lock of [false, true]) {
    const f = live(lock);
    const c = f.controller;
    await c.mount(0, true, true);
    if (lock) await c.unlock();
    const read = () => c.account(async id => id);
    const told = (person: string) => c.account(async id => id, person);
    assert.equal(await told(account.id), account.id);
    // Somebody else's decision is never told, not even with the app open and this account behind it.
    await assert.rejects(told('2'), (error: Error) => error instanceof NotAsked && !error.offline);
    c.background(Date.now());
    assert.equal(c.snapshot().status, lock ? 'locked' : 'signedIn');
    await assert.rejects(read(), /unavailable/);
    await assert.rejects(told('2'), /unavailable/);
    assert.equal(await told(account.id), account.id);
    // It shows nothing and unlocks nothing.
    assert.equal(c.snapshot().status, lock ? 'locked' : 'signedIn');
    // Signing out ends it at once.
    const leaving = c.signOut();
    await assert.rejects(told(account.id));
    await leaving;
  }
});

test('what one person did is never told for the next one who signs in, also when it was already waiting', async () => {
  const f = live(false);
  const c = f.controller;
  await c.mount(0, true, true);
  let release = () => {};
  // On its way when its person leaves.
  const first = c.account(async (id, token) => { await new Promise<void>(resolve => { release = resolve; }); return id + token; }, account.id);
  await c.signOut();
  f.api.authenticate = async () => ({ ...account, id: '2', email: 'other@example.com', access: 'theirs', expiresAt: Date.now() + hour });
  await c.signIn('other@example.com', 'discarded');
  assert.equal(c.snapshot().userId, '2');
  release();
  await assert.rejects(first);
  // Tried again a few seconds later, with the other person's app open.
  await assert.rejects(c.account(async () => assert.fail('told for somebody else'), account.id), NotAsked);
  assert.equal(await c.account(async (id, token) => id + token, '2'), '2theirs');
});

test('a decision isn’t told behind the lock any longer than a return would open without asking', async () => {
  const f = live(true);
  const c = f.controller;
  await c.mount(0, true, true);
  await c.unlock();
  c.background(Date.now() - 60_000);
  await assert.rejects(c.account(async () => assert.fail('told too late'), account.id), /unavailable/);
  await c.foreground(Date.now());
  assert.equal(c.snapshot().status, 'locked');
  await assert.rejects(c.account(async () => assert.fail('told behind the lock'), account.id), /unavailable/);
  // The same person is back.
  await c.unlock();
  assert.equal(await c.account(async id => id, account.id), account.id);
});

test('a refused password is told apart from one nobody could check, until the next step', async () => {
  const f = setup();
  f.saved = null;
  const c = f.controller;
  await c.retry();
  const refused: boolean[] = [];
  c.subscribe(() => refused.push(c.snapshot().refused));
  const answer = (error: Error | null) => { f.api.authenticate = async () => { if (error) throw error; return account; }; };
  const attempt = async (error: Error | null) => { answer(error); await c.signIn(account.email, 'discarded'); return c.snapshot(); };

  assert.deepEqual(await attempt(new Refused('No')).then(s => [s.status, s.error, s.refused]), ['signedOut', 'No', true]);
  c.clearError();
  assert.deepEqual([c.snapshot().error, c.snapshot().refused], [null, false]);
  // Too many attempts, a sign-up that failed, and no connection: what was typed may be right.
  for (const error of [new AuthError('Wait'), new Error('offline')]) {
    await attempt(new Refused('No'));
    refused.length = 0;
    assert.equal((await attempt(error)).refused, false);
    assert.deepEqual(refused, [false, false]);
  }
  await attempt(new Refused('No'));
  const last = await attempt(null);
  assert.deepEqual([last.status, last.error, last.refused], ['signedIn', null, false]);
  // Nothing of the password is kept anywhere.
  assert.doesNotMatch(JSON.stringify([c.snapshot(), f.saved]), /discarded/);
});

test('provider return shows progress immediately, with no success before secure storage finishes', async () => {
  const f = setup();
  f.saved = null;
  const c = f.controller;
  await c.retry();
  const exchange = pause(), storage = pause();
  f.device.save = async value => { await storage.waiting; f.saved = value; };
  const pending = c.signInWithProvider('google', async exchanging => {
    exchanging();
    await exchange.waiting;
    return account;
  });
  function waiting() {
    const { status, exchanging, userId, email } = c.snapshot();
    assert.deepEqual([status, exchanging, userId, email], ['submitting', true, null, null]);
    assert.equal(c.consumeFreshSignIn(), false);
  }
  waiting();
  exchange.resume();
  await settle();
  waiting();
  storage.resume();
  await pending;
  assert.equal(c.snapshot().exchanging, undefined);
  assert.equal(c.consumeFreshSignIn(), true);
  assert.equal(c.consumeFreshSignIn(), false);
});

test('failed or stale provider callbacks cannot enter the next sign-in or claim success', async () => {
  const f = setup();
  f.saved = null;
  const c = f.controller;
  await c.retry();
  let previous!: () => void;
  await c.signInWithProvider('google', async exchanging => {
    previous = exchanging;
    return null;
  });
  await c.signInWithProvider('google', async exchanging => {
    previous();
    assert.equal(c.snapshot().exchanging, undefined);
    exchanging();
    throw new AuthError('Try again.');
  });
  assert.equal(c.snapshot().error, 'Try again.');
  assert.equal(c.snapshot().exchanging, undefined);
  assert.equal(c.consumeFreshSignIn(), false);
  assert.equal(f.saved, null);
});
