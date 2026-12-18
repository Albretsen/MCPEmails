/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { NotificationPreferences } from '../src/settings/contract.ts';
import { createNotificationWriter } from '../src/settings/notificationWriter.ts';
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
    select: (fields: Partial<NotificationPreferences>) => writer.select(box.id, fields),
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
