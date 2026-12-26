import assert from 'node:assert/strict';
import test from 'node:test';
import { draftSwitch, inboxClient } from '../src/settings/inboxClient.ts';

const scope = { userId: 'u', workspaceId: 'w' };
const tick = () => new Promise(done => setImmediate(done));

function client(answer: object) {
  const sent: unknown[] = [];
  const request = async (path: string, options: { body: unknown }) => {
    assert.equal(path, '/mailbox');
    sent.push(options.body);
    return { user: { id: 'u' }, workspaceId: 'w', mailboxId: 'box', ...answer };
  };
  return { sent, ...inboxClient(request as never, scope, 'box') };
}

test('a change says what it replaces, and the answer has to be about this inbox', async () => {
  const c = client({ name: 'Sam', showDraft: true, health: 'healthy' });
  assert.equal(await c.rename(' Sam ', 'Samuel'), 'Sam');
  assert.equal(await c.drafts(), true);
  await c.showDrafts(true, false);
  assert.equal(await c.check(), 'healthy');
  const box = { mailboxId: 'box', workspaceId: 'w' };
  assert.deepEqual(c.sent, [{ action: 'sender', name: ' Sam ', previous: 'Samuel', ...box }, { action: 'details', ...box },
    { action: 'draft', showDraft: true, previous: false, ...box }, { action: 'check', ...box }]);
  for (const other of [{ mailboxId: 'another' }, { workspaceId: 'another' }, { user: { id: 'another' } }])
    await assert.rejects(client({ name: 'Sam', ...other }).rename('Sam', ''));
});

test('an answer that doesn’t say what was saved is no success', async () => {
  await assert.rejects(client({}).rename('Sam', ''));
  await assert.rejects(client({ showDraft: false }).showDrafts(true, false));
  // A workspace without drafts in the chat says nothing about them. That is no error.
  assert.equal(await client({}).drafts(), undefined);
});

/** A server that keeps the switch and can lose answers. */
function drafts(on: boolean | undefined) {
  const server = { on, calls: [] as boolean[], offline: false, lost: false };
  const shown: (boolean | undefined)[] = [];
  let failures = 0;
  let answer: (() => void) | undefined;
  const c = draftSwitch({
    async drafts() { if (server.offline) throw Error('offline'); return server.on; },
    async showDrafts(next, previous) {
      server.calls.push(next);
      await new Promise<void>(resolve => { answer = resolve; });
      if (server.offline || server.on !== previous) throw Error('refused');
      server.on = next;
      if (server.lost) throw Error('no answer');
    },
  }, value => { shown.push(value); }, () => { failures++; });
  return { server, shown, failures: () => failures, ...c, async reply() { await tick(); answer?.(); answer = undefined; await tick(); } };
}

test('the switch moves at once, and taps on the way become one more change', async () => {
  const s = drafts(false);
  assert.equal(await s.load(), true);
  void s.set(true);
  assert.deepEqual(s.shown, [false, true]);
  void s.set(false);
  void s.set(true);
  void s.set(false);
  await s.reply();
  await s.reply();
  assert.deepEqual(s.server.calls, [true, false]);
  assert.equal(s.server.on, false);
  assert.equal(s.shown.at(-1), false);
  assert.equal(s.failures(), 0);
});

test('a failure puts the switch back and says so', async () => {
  const s = drafts(false);
  await s.load();
  s.server.offline = true;
  void s.set(true);
  await s.reply();
  assert.equal(s.shown.at(-1), false);
  assert.equal(s.failures(), 1);
  // The next tap works from what the server really has.
  s.server.offline = false;
  void s.set(true);
  await s.reply();
  assert.equal(s.server.on, true);
  assert.equal(s.failures(), 1);
});

test('only the answer was lost: nothing failed, and nothing is said', async () => {
  const s = drafts(false);
  await s.load();
  s.server.lost = true;
  void s.set(true);
  await s.reply();
  assert.equal(s.shown.at(-1), true);
  assert.equal(s.failures(), 0);
});

test('unknown stays unknown: nothing to switch, and it is asked again later', async () => {
  const s = drafts(undefined);
  void s.set(true);
  assert.deepEqual(s.shown, []);
  s.server.offline = true;
  assert.equal(await s.load(), false);
  assert.deepEqual(s.shown, []);
  s.server.offline = false;
  assert.equal(await s.load(), true);
  assert.deepEqual(s.shown, [undefined]);
});

test('a page that is read again doesn’t take back a switch that was just moved', async () => {
  const s = drafts(false);
  await s.load();
  void s.set(true);
  await s.load();
  assert.equal(s.shown.at(-1), true);
  await s.reply();
  assert.equal(s.shown.at(-1), true);
  assert.equal(s.server.on, true);
});
