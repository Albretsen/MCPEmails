/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettingsClient } from '../src/settings/client.ts';
import type { AppData, NotificationPreferences } from '../src/settings/contract.ts';
import { createInboxChanges } from '../src/settings/inboxChanges.ts';
import { inboxClient } from '../src/settings/inboxClient.ts';
import { sampleSettings, type InboxChange } from '../src/settings/presentation.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';

const quiet = { quietStart: 1320, quietEnd: 420, quietTimezone: 'Europe/Oslo' };
const soon = () => new Promise(resolve => setImmediate(resolve));
/** Long enough for everything that is on its way. */
const settle = async () => { for (let i = 0; i < 60; i++) await soon(); };
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/** A server with two inboxes, and phones that can lose it at any point. */
function office() {
  const data = sampleSettings();
  const [first, second] = data.mailboxes;
  const server = { data, online: true, /** Of the next write: only its answer is lost. */ lost: false,
    /** With the next answer the connection goes as well. */ cut: false, status: undefined as number | undefined, writes: [] as unknown[], reads: 0 };
  const failure = () => Object.assign(new Error('Request failed'), server.status ? { status: server.status } : {});
  async function write(what: unknown, run: () => void) {
    await soon();
    if (!server.online) throw new Error('No connection');
    server.writes.push(what);
    if (server.status) throw failure();
    run();
    if (server.cut) server.online = server.cut = false;
    if (server.lost || !server.online) { server.lost = false; throw new Error('No answer'); }
  }
  const find = (id: string) => data.mailboxes.find(box => box.id === id)!;

  /** The app, opened with what this phone kept of it. */
  const store = createStore();
  const shelf = () => store.shelf('staging:casey', 'w');
  function phone({ stale = false } = {}) {
    const kept = shelf().get('typed/outbox');
    if (kept) shelf().set('typed/outbox', copy(kept));
    const timers = new Map<number, () => void>();
    let next = 0;
    const outbox = createOutbox(shelf(), { clock: { set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); } } });
    const app = { stale, account: copy(data) as AppData };
    const back: [string, unknown][] = [];
    const changes = createInboxChanges({
      outbox, account: () => app.account, fresh: () => app.stale ? undefined : app.account,
      async load() {
        await soon();
        if (!server.online) throw new Error('No connection');
        server.reads++;
        return copy(data);
      },
      notify: async (id, to) => { await write([id, to], () => { find(id).notifications = copy(to); }); return copy(data); },
      rename: (id, name, previous) => write([id, name, previous], () => {
        if ((find(id).displayName ?? '') !== previous) throw Object.assign(new Error('Request failed'), { status: 409 });
        find(id).displayName = name || undefined;
      }),
      show(value) { app.account = value; },
      back(box, fields) { back.push([box.email, fields]); },
    });
    const stop = changes.start();
    return {
      app, back, stop, outbox, save: changes.save,
      shown: () => changes.view(app.account).mailboxes.map(({ notifications, displayName }) => ({ ...notifications, name: displayName })),
      /** The next moment it tries again by itself. */
      async tick() { for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); },
      async close() { stop(); await settle(); },
    };
  }
  return { server, first, second, phone };
}

test('a switch moves at once, and taps while it is being saved become one more change', async () => {
  const { server, first, phone } = office();
  const before = first.notifications;
  const { shown, save, app } = phone();
  await settle();
  const other = shown()[1];
  assert.equal(save([first.id], { notifications: { enabled: false } }), true);
  assert.equal(shown()[0].enabled, false);
  assert.equal(app.account.mailboxes[0].notifications.enabled, true);
  save([first.id], { notifications: quiet });
  save([first.id], { notifications: { payloadMode: 'rich' } });
  save([first.id], { notifications: { enabled: true } });
  const all = { enabled: true, payloadMode: 'rich', ...quiet };
  // In the inbox it was made for, and in no other.
  assert.deepEqual(shown(), [{ ...all, name: 'Alex' }, other]);
  await settle();
  assert.deepEqual(server.writes, [[first.id, { ...before, enabled: false }], [first.id, all]]);
  assert.deepEqual(first.notifications, all);
  // Nothing moved on the screen when the server had it.
  assert.deepEqual(shown(), [{ ...all, name: 'Alex' }, other]);
});

test('without a connection it stays as it was chosen, also after the app was closed, and is saved when there is one', async () => {
  const { server, first, second, phone } = office();
  const { save, shown, back, tick, close } = phone();
  server.online = false;
  save([first.id, second.id], { notifications: quiet });
  await settle();
  await tick();
  assert.deepEqual(shown().map(({ quietStart }) => quietStart), [1320, 1320]);
  await close();

  const again = phone({ stale: true });
  assert.deepEqual(again.shown().map(({ quietStart, enabled }) => [quietStart, enabled]), [[1320, true], [1320, false]]);
  await settle();
  server.online = true;
  await again.tick();
  assert.deepEqual([first, second].map(box => box.notifications.quietEnd), [420, 420]);
  assert.deepEqual([first, second].map(box => box.notifications.enabled), [true, false]);
  assert.equal(server.writes.length, 2);
  assert.deepEqual([...back, ...again.back], []);
  assert.deepEqual(again.outbox.snapshot(), []);
});

test('only what was changed here is written, over what has changed elsewhere since', async () => {
  const { server, first, phone } = office();
  const { save, back, tick, app } = phone();
  server.online = false;
  save([first.id], { notifications: { enabled: false } });
  await settle();
  // On the web, meanwhile.
  first.notifications = { ...first.notifications, ...quiet };
  server.online = true;
  app.stale = true;
  await tick();
  assert.deepEqual(first.notifications, { enabled: false, payloadMode: 'private', ...quiet });
  assert.deepEqual(back, []);
});

test('the same thing changed elsewhere stays, and somebody is told', async () => {
  const { server, first, phone } = office();
  const { save, shown, back, tick, app } = phone();
  server.online = false;
  save([first.id], { notifications: quiet });
  await settle();
  first.notifications = { ...first.notifications, ...quiet, quietEnd: 300 };
  server.online = true;
  app.stale = true;
  await tick();
  assert.equal(shown()[0].quietEnd, 300);
  assert.equal(server.writes.length, 0);
  assert.deepEqual(back, [[first.email, quiet]]);
});

test('a lost answer is no lost change: it isn’t written twice and nobody is told', async () => {
  const { server, first, phone } = office();
  const { save, shown, back, outbox } = phone();
  server.lost = true;
  save([first.id], { notifications: { enabled: false } });
  await settle();
  assert.equal(shown()[0].enabled, false);
  assert.equal(server.writes.length, 1);
  assert.deepEqual([back, outbox.snapshot()], [[], []]);
});

test('chosen again after a lost answer: the server ends with the last choice, and nobody is told', async () => {
  const at = (quietStart: number): InboxChange => ({ notifications: { quietStart } });
  // Back to what it was, on to something else, and the same for a name.
  const choices: [InboxChange, InboxChange, unknown][] = [[at(1380), at(1320), 1320], [at(1380), at(1260), 1260],
    [{ name: 'Al' }, { name: 'Alex' }, 'Alex'], [{ name: 'Al' }, { name: 'Alex S' }, 'Alex S']];
  for (const stale of [true, false]) for (const [once, again, last] of choices) {
    const { server, first, phone } = office();
    first.notifications = { ...first.notifications, ...quiet };
    const { save, shown, back, tick, app, outbox } = phone();
    server.cut = true;
    save([first.id], once);
    await settle();
    assert.equal(server.online, false);
    save([first.id], again);
    await settle();
    server.online = true;
    app.stale = stale;
    await tick();
    const [now, here] = 'name' in again ? [first.displayName, shown()[0].name] : [first.notifications.quietStart, shown()[0].quietStart];
    assert.deepEqual([now, here, back, outbox.snapshot()], [last, last, [], []]);
  }
});

test('what the server refuses goes back, and trouble there is waited out for a while', async () => {
  const { server, first, phone } = office();
  const { save, shown, back, tick } = phone();
  server.status = 403;
  save([first.id], { notifications: { enabled: false } });
  await settle();
  assert.equal(shown()[0].enabled, true);
  assert.equal(back.length, 1);
  assert.equal(server.writes.length, 1);

  server.status = 503;
  save([first.id], { notifications: { enabled: false } });
  await settle();
  assert.equal(shown()[0].enabled, false);
  server.status = undefined;
  await tick();
  assert.equal(first.notifications.enabled, false);
  assert.equal(back.length, 1);
});

test('nothing is written for an inbox that is gone, or whose id now has another address', async () => {
  for (const change of ['gone', 'other'] as const) {
    const { server, first, phone } = office();
    const { save, back, tick, app, outbox } = phone();
    server.online = false;
    save([first.id], { notifications: { enabled: false } });
    await settle();
    if (change === 'gone') server.data.mailboxes.shift(); else first.email = 'another@example.com';
    server.online = true;
    app.stale = true;
    await tick();
    assert.deepEqual([server.writes, back, outbox.snapshot()], [[], [], []]);
  }
});

test('what can’t be saved is not chosen: hours that are no period, an inbox that isn’t there, somebody who only reads', () => {
  const { first, phone } = office();
  const { save, shown, app, outbox } = phone();
  const before = shown();
  const refused: Partial<NotificationPreferences>[] = [{ ...quiet, quietEnd: quiet.quietStart }, { ...quiet, quietStart: -1 }, { quietStart: 60 }];
  for (const notifications of refused) assert.equal(save([first.id], { notifications }), false);
  assert.equal(save([first.id, 'gone'], { notifications: quiet }), false);
  assert.equal(save([], { notifications: quiet }), false);
  app.account.canWrite = false;
  assert.equal(save([first.id], { notifications: quiet }), false);
  assert.deepEqual([shown(), outbox.snapshot()], [before, []]);
  // Chosen again as it is: there is nothing to save.
  app.account.canWrite = true;
  assert.equal(save([first.id], { notifications: { enabled: true } }), true);
  assert.deepEqual(outbox.snapshot(), []);
});

test('a name is saved the way the server writes it, next to everything else about its inbox', async () => {
  const { server, first, phone } = office();
  const { save, shown, back, tick, app } = phone();
  const other = shown()[1];
  server.online = false;
  save([first.id], { name: '  Alex \n <Studio>  ' });
  save([first.id], { notifications: { enabled: false } });
  assert.deepEqual([shown()[0].name, shown()[0].enabled, shown()[1]], ['Alex Studio', false, other]);
  await settle();
  server.online = true;
  app.stale = true;
  await tick();
  assert.deepEqual([first.displayName, first.notifications.enabled], ['Alex Studio', false]);
  assert.deepEqual(server.writes[0], [first.id, 'Alex Studio', 'Alex']);
  assert.deepEqual(back, []);

  // Taken away again.
  save([first.id], { name: ' ' });
  assert.equal(shown()[0].name, undefined);
  await settle();
  assert.equal(first.displayName, undefined);
});

test('a name that somebody else changed first comes back to whoever typed it', async () => {
  const { server, first, phone } = office();
  const { save, shown, back } = phone();
  // This phone hasn’t heard of it.
  first.displayName = 'Alexandra';
  save([first.id], { name: 'Alex S' });
  await settle();
  assert.deepEqual(back, [[first.email, { name: 'Alex S' }]]);
  assert.equal(first.displayName, 'Alexandra');
  assert.equal(shown()[0].name, 'Alexandra');
  assert.equal(server.reads, 1);
});

test('the same answer gives the same view, until something is changed', () => {
  const { first, phone } = office();
  const { app, save, outbox } = phone();
  const changes = createInboxChanges({ outbox, account: () => app.account } as never);
  assert.equal(changes.view(app.account), app.account);
  save([first.id], { notifications: { enabled: false } });
  const view = changes.view(app.account);
  assert.notEqual(view, app.account);
  assert.equal(changes.view(app.account), view);
});

test('the server is asked with the same requests as by the versions that saved at once', async () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const data: AppData = { ...sampleSettings(), user: { id: id(1), email: 'casey@example.com' }, workspaceId: id(2) };
  data.mailboxes.forEach((box, i) => { box.id = id(10 + i); });
  const [first] = data.mailboxes;
  const scope = { userId: data.user.id, workspaceId: data.workspaceId };
  const asked: unknown[] = [];
  const request = async (path: string, { method, body }: { method: string; body: Record<string, unknown> }) => {
    asked.push([method, path, body]);
    if (path === '/mailbox') {
      first.displayName = body.name as string;
      return { user: data.user, workspaceId: data.workspaceId, mailboxId: body.mailboxId, name: body.name };
    }
    if (path === '/settings/notifications') first.notifications = body.preferences as NotificationPreferences;
    return copy(data);
  };
  const client = createSettingsClient(request as never);
  const shown = { data: copy(data) };
  const changes = createInboxChanges({
    outbox: createOutbox(createStore().shelf('staging:casey', 'w')), account: () => shown.data, fresh: () => shown.data, load: client.load,
    notify: client.setNotifications, rename: (id, name, previous) => inboxClient(request as never, scope, id).rename(name, previous),
    show: data => { shown.data = data; }, back: () => assert.fail('nothing was refused'),
  });
  const stop = changes.start();
  changes.save([first.id], { notifications: quiet });
  await settle();
  changes.save([first.id], { name: 'Alex S' });
  await settle();
  stop();
  assert.deepEqual(asked, [
    // Exactly these five: the server refuses any other number of them.
    ['PATCH', '/settings/notifications', { mailboxId: first.id, preferences: { enabled: true, payloadMode: 'private', ...quiet } }],
    ['POST', '/mailbox', { action: 'sender', name: 'Alex S', previous: 'Alex', mailboxId: first.id, workspaceId: scope.workspaceId }],
    // What the server made of a name is read from the account.
    ['GET', '/settings', undefined],
  ]);
});
