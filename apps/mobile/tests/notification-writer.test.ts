/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { NotificationPreferences } from '../src/settings/contract.ts';
import { afterwards, createNotificationWriter } from '../src/settings/notificationWriter.ts';
import { displayedNotifications, sampleSettings, type Store } from '../src/settings/presentation.ts';

const quiet = { quietStart: 1320, quietEnd: 420, quietTimezone: 'Europe/Oslo' };

function scenario() {
  const data = sampleSettings();
  const box = data.mailboxes[0];
  const writes: NotificationPreferences[] = [];
  let failures = 0;
  let finish!: (ok: boolean) => void;
  const store: Store = { data, saving: false, stale: false, save: async () => false };
  const writer = createNotificationWriter(() => store.stale ? undefined : data, (id, next) => {
    assert.equal(id, box.id);
    writes.push(next);
    return new Promise<boolean>(resolve => { finish = resolve; });
  }, value => { store.pendingNotifications = value; }, () => { failures++; });
  return {
    data, store, box, writer, writes, failures: () => failures,
    select: (fields: Partial<NotificationPreferences>) => writer.select([box.id], fields),
    shown: () => displayedNotifications(store, box),
    async reply(ok = true) {
      if (ok) box.notifications = writes.at(-1)!;
      finish(ok);
      await Promise.resolve();
    },
  };
}

test('each selection starts saving immediately and rapid taps merge without reverting other fields', async () => {
  const s = scenario();
  const first = s.select({ enabled: false });
  assert.equal(s.writes.length, 1);
  assert.equal(s.shown().enabled, false);
  assert.equal(s.box.notifications.enabled, true);
  void s.select(quiet);
  void s.select({ payloadMode: 'rich' });
  void s.select({ enabled: true });
  const expected = { enabled: true, payloadMode: 'rich', ...quiet };
  assert.deepEqual(s.shown(), expected);
  assert.equal(s.writes.length, 1);
  assert.equal(displayedNotifications(s.store, s.data.mailboxes[1]), s.data.mailboxes[1].notifications);
  await s.reply();
  assert.deepEqual(s.writes[1], expected);
  await s.reply();
  assert.equal(await first, true);
  assert.equal(s.store.pendingNotifications, undefined);
  assert.deepEqual(s.box.notifications, expected);
});

test('invalid quiet hours never reach the server or replace the last valid selection', async () => {
  const s = scenario();
  const result = s.select(quiet);
  assert.equal(await s.select({ quietEnd: quiet.quietStart }), false);
  assert.equal(await s.select({ quietStart: -1 }), false);
  assert.equal(s.shown().quietEnd, quiet.quietEnd);
  await s.reply();
  assert.equal(await result, true);
  assert.equal(s.writes.length, 1);
});

test('failed writes roll back queued changes and allow a fresh selection after refresh', async () => {
  const s = scenario();
  const result = s.select(quiet);
  void s.select({ enabled: false });
  await s.reply(false);
  assert.equal(await result, false);
  assert.equal(s.shown(), s.box.notifications);
  assert.equal(s.writes.length, 1);
  assert.equal(s.failures(), 1);
  const retry = s.select({ enabled: false });
  await s.reply();
  assert.equal(await retry, true);
  assert.equal(s.box.notifications.quietStart, null);
});

test('queued changes never cross session, permission, or mailbox boundaries', async () => {
  for (const reason of ['cancel', 'user', 'workspace', 'email', 'permission', 'stale']) {
    const s = scenario();
    const result = s.select(quiet);
    void s.select({ enabled: false });
    if (reason === 'cancel') s.writer.cancel();
    if (reason === 'user') s.data.user.id = 'other';
    if (reason === 'workspace') s.data.workspaceId = 'other';
    if (reason === 'email') s.box.email = 'other@example.com';
    if (reason === 'permission') s.data.canWrite = false;
    if (reason === 'stale') s.store.stale = true;
    await s.reply();
    assert.equal(await result, false);
    assert.equal(s.writes.length, 1);
    assert.equal(s.store.pendingNotifications, undefined);
    assert.equal(s.failures(), reason === 'cancel' ? 0 : 1);
  }
});

/** Two inboxes, and a server that answers one request at a time. */
function both() {
  const data = sampleSettings();
  const [first, second] = data.mailboxes;
  const writes: [string, NotificationPreferences][] = [];
  const store: Store = { data, saving: false, stale: false, save: async () => false };
  let finish!: (ok: boolean) => void;
  let failures = 0;
  const writer = createNotificationWriter(() => data, (id, next) => {
    writes.push([id, next]);
    return new Promise<boolean>(resolve => { finish = resolve; });
  }, value => { store.pendingNotifications = value; }, () => { failures++; });
  return { data, first, second, writes, store, writer, failures: () => failures,
    shown: () => data.mailboxes.map(box => displayedNotifications(store, box)),
    async reply(ok = true) {
      const [id, next] = writes.at(-1)!;
      if (ok) data.mailboxes.find(box => box.id === id)!.notifications = next;
      finish(ok);
      await Promise.resolve();
    } };
}

test('quiet hours for all inboxes show at once and are saved one after another, each with its own other settings', async () => {
  const s = both();
  const result = s.writer.select([s.first.id, s.second.id], quiet);
  assert.deepEqual(s.shown().map(({ quietStart }) => quietStart), [1320, 1320]);
  assert.deepEqual(s.shown().map(({ enabled }) => enabled), [true, false]);
  assert.deepEqual(s.writes, [[s.first.id, { ...s.first.notifications, ...quiet }]]);
  await s.reply();
  assert.deepEqual(s.writes[1], [s.second.id, { ...s.second.notifications, ...quiet }]);
  // A tap for one of them joins what is under way.
  void s.writer.select([s.first.id], { enabled: false });
  await s.reply();
  assert.equal(s.writes.length, 3);
  assert.equal(s.writes[2][0], s.first.id);
  await s.reply();
  assert.equal(await result, true);
  assert.deepEqual(s.data.mailboxes.map(box => [box.notifications.enabled, box.notifications.quietEnd]), [[false, 420], [false, 420]]);
  assert.equal(s.failures(), 0);
});

test('one failure stops the rest, and nothing is chosen for an inbox that isn’t there', async () => {
  const s = both();
  assert.equal(await s.writer.select([s.first.id, 'gone'], quiet), false);
  assert.equal(await s.writer.select([], quiet), false);
  assert.equal(s.writes.length, 0);
  const result = s.writer.select([s.first.id, s.second.id], quiet);
  await s.reply(false);
  assert.equal(await result, false);
  assert.equal(s.writes.length, 1);
  assert.deepEqual(s.shown(), s.data.mailboxes.map(box => box.notifications));
  assert.equal(s.failures(), 1);
});

test('leaving the app loses no tap: what the server never got is saved again, and what changed elsewhere stays', () => {
  const s = both();
  assert.equal(s.writer.cancel(), undefined);
  void s.writer.select([s.first.id, s.second.id], quiet);
  const lost = s.writer.cancel()!;
  assert.deepEqual([...lost.keys()], [s.first.id, s.second.id]);
  assert.equal(s.store.pendingNotifications, undefined);
  const next = (box: typeof s.first) => ({ ...box.notifications, ...quiet });
  assert.deepEqual(afterwards(s.data, lost), { again: [[s.first.id, next(s.first)], [s.second.id, next(s.second)]], changed: false });
  // The answer was lost, not the change.
  s.first.notifications = next(s.first);
  assert.deepEqual(afterwards(s.data, lost), { again: [[s.second.id, next(s.second)]], changed: false });
  s.second.notifications = { ...s.second.notifications, payloadMode: 'rich' };
  assert.deepEqual(afterwards(s.data, lost), { again: [], changed: true });
  s.data.mailboxes.pop();
  assert.deepEqual(afterwards(s.data, lost), { again: [], changed: false });
});
