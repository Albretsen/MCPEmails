/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppData, Policy } from '../src/settings/contract.ts';
import { createRuleWriter } from '../src/settings/ruleWriter.ts';
import { displayedRule, policyLabel, relaxesRule, sampleSettings, type Store } from '../src/settings/presentation.ts';

function scenario() {
  const data = sampleSettings();
  const box = data.mailboxes[0];
  const writes: [Policy, Policy][] = [];
  let failures = 0;
  let resolve!: (ok: boolean) => void;
  const store: Store = { data, saving: false, stale: false, save: async () => false };
  let answer: ((data?: AppData) => void) | undefined;
  const writer = createRuleWriter({
    shown: () => data, fresh: () => store.stale ? undefined : data,
    read: () => new Promise(done => { answer = done; }),
    write(id, change) {
      assert.equal(id, box.id);
      writes.push([change.expectedPolicy, change.policy]);
      return new Promise<boolean>(done => { resolve = done; });
    },
    display: value => { store.pendingRule = value; }, failed: () => { failures++; },
  });
  const shown = () => displayedRule(store, box);
  return {
    data, box, store, writer, writes, shown, failures: () => failures,
    choose: (policy: Policy, expectedPolicy = shown()) => writer.select(box.id, { policy, expectedPolicy }),
    async reply(policy: Policy, ok = true) {
      box.policy = policy;
      resolve(ok);
      await Promise.resolve();
    },
    /** The account has been read again. Without anything: there was no answer. */
    async read(data?: AppData) {
      answer!(data);
      await Promise.resolve();
    },
  };
}

test('selection and mailbox labels change immediately without changing the verified snapshot', async () => {
  const s = scenario();
  const result = s.choose('inline');
  assert.equal(s.box.policy, 'dashboard');
  assert.equal(s.shown(), 'inline');
  assert.equal(policyLabel(s.store, s.box, 'ios'), 'Asks you first, also in the chat');
  assert.equal(displayedRule(s.store, { ...s.box, id: 'elsewhere' }), 'dashboard');
  await s.reply('inline');
  assert.ok(await result);
  assert.equal(s.store.pendingRule, undefined);
  assert.equal(s.shown(), 'inline');
});

test('rapid taps coalesce to the last rule and compare each write against the last confirmed response', async () => {
  const s = scenario();
  const result = s.choose('inline');
  void s.choose('chat');
  void s.choose('off');
  assert.equal(s.shown(), 'off');
  assert.deepEqual(s.writes, [['dashboard', 'inline']]);
  await s.reply('inline');
  assert.equal(s.shown(), 'off');
  assert.deepEqual(s.writes, [['dashboard', 'inline'], ['inline', 'off']]);
  await s.reply('off');
  assert.ok(await result);
  assert.equal(s.failures(), 0);
});

test('changing back to the original value persists even after leaving the editor', async () => {
  const s = scenario();
  const result = s.choose('inline');
  void s.choose('dashboard');
  await s.reply('inline');
  assert.deepEqual(s.writes[1], ['inline', 'dashboard']);
  await s.reply('dashboard');
  assert.ok(await result);
  assert.equal(s.shown(), 'dashboard');
});

test('failed and conflicting responses unwind the selection and never replay queued writes', async () => {
  for (const policy of ['dashboard', 'chat'] as const) {
    const s = scenario();
    const result = s.choose('inline');
    void s.choose('off');
    await s.reply(policy, false);
    assert.equal(await result, false);
    assert.equal(s.shown(), policy);
    assert.equal(s.failures(), 1);
    assert.equal(s.writes.length, 1);
  }
});

test('queued changes cannot cross account, workspace, mailbox, permission or feature boundaries', async () => {
  for (const change of ['user','workspace','mailbox','status','permission','chat','stale']) {
    const s = scenario();
    const result = s.choose('inline');
    void s.choose('chat');
    if (change === 'user') s.data.user.id = 'other';
    if (change === 'workspace') s.data.workspaceId = 'other';
    if (change === 'mailbox') s.box.email = 'new@example.invalid';
    if (change === 'status') s.box.status = 'paused';
    if (change === 'permission') s.box.canEdit = false;
    if (change === 'chat') s.data.chatEnabled = false;
    if (change === 'stale') s.store.stale = true;
    await s.reply('inline');
    if (change === 'stale') await s.read();
    assert.equal(await result, false, change);
    assert.equal(s.writes.length, 1, change);
  }
});

test('a tap right after the app was opened waits for the account, and is compared with the rule there is now', async () => {
  const s = scenario();
  s.store.stale = true;
  const result = s.choose('off');
  assert.equal(s.shown(), 'off');
  assert.deepEqual(s.writes, []);
  s.store.stale = false;
  await s.read(s.data);
  assert.deepEqual(s.writes, [['dashboard', 'off']]);
  await s.reply('off');
  assert.ok(await result);

  // Somebody else has changed it meanwhile, or there is no connection. It shows what the server has, and says so.
  for (const answered of [true, false]) {
    const s = scenario();
    s.store.stale = true;
    const result = s.choose('off');
    if (answered) s.box.policy = 'chat';
    await s.read(answered ? s.data : undefined);
    assert.equal(await result, false);
    assert.deepEqual([s.writes, s.shown(), s.failures()], [[], answered ? 'chat' : 'dashboard', 1]);
  }
});

test('a stale prompt cannot save over a different policy, and background cancels any queued intent', async () => {
  const s = scenario();
  assert.equal(await s.choose('off', 'chat'), false);
  assert.equal(s.writes.length, 0);
  const result = s.choose('inline');
  void s.choose('off');
  s.writer.cancel();
  assert.equal(s.shown(), 'dashboard');
  await s.reply('inline');
  assert.equal(await result, false);
  assert.equal(s.writes.length, 1);
  assert.equal(s.failures(), 0);
});

test('only weaker safeguards require confirmation, including skipped intermediate states', () => {
  const s = scenario();
  for (const from of ['dashboard','inline','chat','off'] as const) {
    s.box.policy = from;
    for (const to of ['dashboard','inline','chat','off'] as const) {
      const rank = { dashboard: 2, inline: 2, chat: 1, off: 0 };
      assert.equal(relaxesRule(s.store, s.box, to), rank[to] < rank[from]);
    }
  }
  s.box.policy = 'off';
  s.store.pendingRule = { id: s.box.id, policy: 'off', inFlight: 'dashboard' };
  assert.ok(relaxesRule(s.store, s.box, 'chat'));
});

test('failed second write rolls back only the optimistic selection, leaving the first committed value', async () => {
  const s = scenario();
  const result = s.choose('inline');
  void s.choose('chat');
  await s.reply('inline');
  assert.equal(s.shown(), 'chat');
  await s.reply('inline', false);
  assert.equal(await result, false);
  assert.equal(s.shown(), 'inline');
  assert.equal(s.failures(), 1);
  assert.deepEqual(s.writes, [['dashboard', 'inline'], ['inline', 'chat']]);
});
