import assert from 'node:assert/strict';
import test from 'node:test';
import type { Access } from '../src/auth/Account.ts';
import { previewChoice } from '../src/notifications/previewChoice.ts';
import { createPushController } from '../src/notifications/pushController.ts';
import { pushConsent } from '../src/notifications/pushConsent.ts';

const settled = () => new Promise(resolve => setImmediate(resolve));
const hour = 60 * 60 * 1000;

// What this phone keeps: a stored value, and the key native code opens a subject with.
function keeper(stored: string | null = null) {
  let made = 0;
  const phone = { stored, native: undefined as string | null | undefined, refuses: false, broken: false };
  const choice = previewChoice({
    digest: async value => 'hash:' + value,
    get: async () => phone.stored,
    set: async value => { if (phone.broken) throw Error('storage'); phone.stored = value; },
    remove: async () => { if (phone.broken) throw Error('storage'); phone.stored = null; },
    share: value => { if (value && phone.refuses) return false; phone.native = value; return true; },
    newKey: async () => 'key' + ++made, uuid: () => 'id' + made,
  });
  return { phone, choice };
}

test('the key is there only for who chose it, stays the same, and is new when it is turned on again', async () => {
  const { phone, choice } = keeper();
  assert.equal(await choice.chosen('first'), false);
  assert.equal(await choice.key('first'), undefined);
  assert.equal(await choice.choose('first', true), true);
  const key = await choice.key('first');
  assert.equal(phone.native, key?.key);
  assert.deepEqual(await choice.key('first'), key);
  assert.equal(await choice.choose('first', false), true);
  assert.equal(phone.native, null);
  assert.equal(phone.stored, null);
  await choice.choose('first', true);
  assert.notEqual((await choice.key('first'))?.key, key?.key);
});

test('after signing out only a hash of the account is left, and coming back makes a new key', async () => {
  const { phone, choice } = keeper();
  await choice.choose('first', true);
  const old = phone.native;
  const resting = choice.rest();
  assert.equal(phone.native, null, 'gone before anything is waited for');
  await resting;
  assert.deepEqual(JSON.parse(phone.stored!), { owner: 'hash:first' });
  assert.equal(await choice.chosen('first'), true);
  const next = await choice.key('first');
  assert.ok(next && next.key !== old);
  assert.equal(phone.native, next.key);
});

test('what was under way at sign-out can’t bring a key back', async () => {
  const { phone, choice } = keeper();
  await choice.choose('first', true);
  const reading = choice.key('first');
  const resting = choice.rest();
  assert.equal(await reading, undefined);
  await resting;
  assert.equal(phone.native, null);
  const turning = choice.choose('first', true);
  await choice.rest();
  await turning;
  assert.equal(phone.native, null);
  assert.equal(JSON.parse(phone.stored!).key, undefined);
});

test('another account never gets the key, and its own choice replaces the first one', async () => {
  const { phone, choice } = keeper(JSON.stringify({ owner: 'hash:first', id: 'old', key: 'left behind' }));
  assert.equal(await choice.chosen('second'), false);
  assert.equal(await choice.key('second'), undefined);
  assert.equal(phone.native, null);
  assert.deepEqual(JSON.parse(phone.stored!), { owner: 'hash:first' });
  assert.equal(await choice.chosen('first'), true, 'the choice waits for its owner');
  await choice.only('second');
  assert.equal(phone.stored, null);
  await choice.choose('second', true);
  await choice.only('second');
  assert.equal(await choice.chosen('second'), true);
});

test('a phone that can’t keep the key keeps no choice either', async () => {
  const { phone, choice } = keeper();
  phone.refuses = true;
  assert.equal(await choice.choose('first', true), false);
  assert.equal(phone.stored, null);
  assert.equal(await choice.chosen('first'), false);
  for (const odd of ['', 'no json', '[]', '{"owner":1}', 'null'])
    assert.equal(await keeper(odd).choice.key('first'), undefined, odd);
});

// The whole of it: the switch, the phone and a server that seals with the key it was last given.
function rig({ stored, saved, server = 'new' }: { stored?: string; saved?: string; server?: 'new' | 'old' } = {}) {
  const { phone, choice } = keeper(stored);
  const net = { server, offline: false, permission: 'authorized', time: 0 };
  const rows = new Map<string, { workspaceId: string; user: string; key?: string }>();
  const sent: string[] = [];
  let registrations = saved ?? null, consent: string | null = null, ids = 0;
  const c = createPushController({
    consent: pushConsent({ digest: async value => 'hash:' + value, get: async () => consent,
      set: async value => { consent = value; }, remove: async () => { consent = null; } }),
    preview: choice,
    native: { capabilities: ['expiring', 'badge', 'preview', 'widget'], statusAsync: async () => net.permission,
      registerAsync: async () => ({ platform: 'ios', token: 'token' }), unregisterAsync: async () => {} },
    uuid: () => 'installation' + ++ids, now: () => net.time,
    read: async () => registrations, save: async value => { registrations = value; },
  });
  const request = (user: string): Access['request'] => async <T>(_path: string, options?: { method?: string; body?: unknown }) => {
    const { installationId, workspaceId, capabilities, previewKey } = options!.body as
      { installationId: string; workspaceId: string; capabilities?: string[]; previewKey?: string };
    sent.push([options!.method, workspaceId, ...(previewKey ? ['key'] : [])].join(' '));
    assert.equal(!!capabilities?.includes('preview'), !!previewKey, 'one never goes without the other');
    if (net.offline) throw Error('offline');
    if (options!.method === 'DELETE') rows.delete(installationId);
    else if (previewKey && net.server === 'old') throw Object.assign(Error('Request failed'), { status: 400 });
    else rows.set(installationId, { workspaceId, user, key: previewKey });
    return { user: { id: user }, workspaceId, ready: true } as T;
  };
  let leave = () => {};
  async function open(workspace: string, user = 'first', others: string[] = []) {
    leave();
    leave = c.attach(user, workspace, request(user), others);
    await c.refresh();
    await settled();
  }
  const keys = () => [...rows.values()].map(row => row.key);
  return { c, phone, net, rows, keys, open, leave: () => leave(), takeSent: () => sent.splice(0), saved: () => registrations };
}

test('the server gets the key with the registration, and loses it when the subject is hidden again', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  assert.deepEqual(h.takeSent(), ['POST A']);
  assert.equal(h.c.subject(), 'off');
  const turning = h.c.showSubject(true);
  assert.equal(h.c.subject(), 'on', 'the switch doesn’t wait');
  await turning;
  assert.deepEqual(h.takeSent(), ['POST A key']);
  assert.deepEqual(h.keys(), [h.phone.native]);
  const first = h.phone.native;
  await h.c.refresh();
  assert.deepEqual(h.keys(), [first], 'the same key for as long as it is on');
  const hiding = h.c.showSubject(false);
  assert.equal(h.phone.native, null, 'nothing can be opened from this moment');
  await hiding;
  assert.deepEqual(h.keys(), [undefined]);
  await h.c.showSubject(true);
  assert.notEqual(h.phone.native, first);
});

test('turning notifications off deletes the key, and turning them on again makes another one', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  await h.c.showSubject(true);
  const first = h.phone.native;
  await h.c.disable();
  await settled();
  assert.equal(h.phone.native, null);
  assert.equal(JSON.parse(h.phone.stored!).key, undefined);
  assert.equal(h.c.subject(), 'on', 'the choice is remembered');
  await h.c.enable();
  assert.ok(h.phone.native && h.phone.native !== first);
  assert.deepEqual(h.keys(), [h.phone.native]);
});

test('signing out deletes the key at once, and only the same account gets the choice back', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  await h.c.showSubject(true);
  const leaving = h.c.signOut();
  assert.equal(h.phone.native, null);
  // The app comes to the front while it signs out.
  await h.c.refresh();
  await leaving;
  await settled();
  assert.equal(h.phone.native, null);
  assert.equal(h.phone.stored, JSON.stringify({ owner: 'hash:first' }));
  h.leave();
  h.takeSent();
  await h.open('A', 'second');
  assert.equal(h.c.subject(), 'off');
  await h.c.enable();
  assert.deepEqual(h.takeSent(), ['POST A'], 'no key for an account that didn’t ask');
  assert.equal(h.phone.native, null);
  assert.equal(h.phone.stored, null, 'the phone follows the second account now');
});

test('the same account finds the subject on again, with a new key', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  await h.c.showSubject(true);
  const first = h.phone.native;
  await h.c.signOut();
  h.leave();
  await h.open('A');
  assert.equal(h.c.snapshot(), 'on');
  assert.equal(h.c.subject(), 'on');
  assert.ok(h.phone.native && h.phone.native !== first);
  assert.deepEqual(h.keys(), [h.phone.native]);
});

test('a session the server ended takes the key with it', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  await h.c.showSubject(true);
  h.c.sessionEnded();
  assert.equal(h.phone.native, null);
  await h.c.refresh();
  await settled();
  assert.equal(h.phone.native, null, 'nothing makes a new one for an account that is gone');
  assert.equal(JSON.parse(h.phone.stored!).key, undefined);
});

test('an account that finds another one’s key on the phone deletes it', async () => {
  const h = rig({ stored: JSON.stringify({ owner: 'hash:first', id: 'old', key: 'left behind' }) });
  await h.open('A', 'second');
  assert.equal(h.phone.native, null);
  assert.equal(JSON.parse(h.phone.stored!).key, undefined);
  await h.c.enable();
  assert.deepEqual(h.takeSent(), ['POST A']);
});

test('an older server gets a registration it understands, and is asked again later', async () => {
  const h = rig({ server: 'old' });
  await h.open('A');
  await h.c.enable();
  h.takeSent();
  await h.c.showSubject(true);
  assert.deepEqual(h.takeSent(), ['POST A key', 'POST A']);
  assert.equal(h.c.snapshot(), 'on');
  assert.equal(h.c.subject(), 'on');
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A'], 'not at every opening');
  h.net.server = 'new';
  h.net.time += hour;
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST A key']);
  assert.deepEqual(h.keys(), [h.phone.native]);
});

test('every workspace that sends notifications here gets the same key, and a new one when it changes', async () => {
  const h = rig();
  await h.open('A', 'first', ['B']);
  await h.c.enable();
  await h.open('B', 'first', ['A']);
  await h.c.enable();
  await h.c.showSubject(true);
  assert.deepEqual(h.keys(), [h.phone.native, h.phone.native]);
  h.takeSent();
  await h.c.refresh();
  assert.deepEqual(h.takeSent(), ['POST B key'], 'the other one already has it');
  await h.c.showSubject(false);
  assert.deepEqual(h.keys(), [undefined, undefined]);
  await h.c.showSubject(true);
  await h.c.disable();
  assert.deepEqual(h.keys(), [h.phone.native], 'still needed for the other workspace');
});

test('the switch for the subject goes back when the phone can’t keep the choice', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  h.phone.refuses = true;
  await h.c.showSubject(true);
  assert.equal(h.c.subject(), 'error');
  h.phone.refuses = false;
  await h.c.showSubject(true);
  assert.equal(h.c.subject(), 'on');
  h.phone.broken = true;
  await h.c.showSubject(false);
  assert.equal(h.c.subject(), 'retryOff');
  h.phone.broken = false;
  // Two quick taps: the last one counts.
  void h.c.showSubject(true);
  await h.c.showSubject(false);
  await settled();
  assert.equal(h.c.subject(), 'off');
  assert.equal(h.phone.native, null);
  assert.equal(h.phone.stored, null);
});

test('notifications blocked in the phone’s settings end the choice as well', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  await h.c.showSubject(true);
  h.net.permission = 'denied';
  await h.c.refresh();
  assert.equal(h.c.snapshot(), 'denied');
  assert.equal(h.c.subject(), 'off');
  assert.equal(h.phone.native, null);
  assert.equal(h.phone.stored, null);
  assert.equal(h.rows.size, 0);
});

test('without a connection notifications stay on, and the server hears of the subject later', async () => {
  const h = rig();
  await h.open('A');
  await h.c.enable();
  h.net.offline = true;
  await h.c.showSubject(true);
  assert.equal(h.c.snapshot(), 'on');
  assert.equal(h.c.subject(), 'on');
  await h.open('A');
  assert.equal(h.c.snapshot(), 'on', 'also when the app starts');
  h.net.offline = false;
  await h.c.refresh();
  assert.deepEqual(h.keys(), [h.phone.native]);
});

test('a late registration for another workspace cannot restore a signed-out preview key', async () => {
  const { phone, choice } = keeper();
  await choice.choose('first', true);
  const started = Promise.withResolvers<void>();
  const registered = Promise.withResolvers<{ platform: 'android'; token: string }>();
  let saved: string | null = JSON.stringify([{ userId: 'first', workspaceId: 'B', installationId: 'id', token: 'device', platform: 'android' }]);
  const c = createPushController({
    preview: choice, uuid: () => 'id',
    consent: { async matches() { return false; }, async clear() {}, async remember() {} },
    native: {
      async statusAsync() { return 'authorized'; },
      registerAsync() { started.resolve(); return registered.promise; },
      async unregisterAsync() {},
    },
    read: async () => saved, save: async value => { saved = value; },
  });
  c.attach('first', 'A', async () => { throw Error('unexpected request'); }, ['B']);
  const refresh = c.refresh();
  await started.promise;
  await c.sessionEnded();
  registered.resolve({ platform: 'android', token: 'late' });
  await refresh;
  await settled();
  assert.equal(phone.native, null);
  assert.equal(saved, null);
});
