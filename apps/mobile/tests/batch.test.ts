import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideSelection, eligible, selectionKey } from '../src/settings/batch.ts';
import { canAct } from '../src/settings/approval.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';

const item: AttentionItem = {
  kind: 'approval', id: 'one', mailboxId: 'main', revision: 2, createdAt: '2026-12-21T10:00:00Z',
  subject: 'Workshop', recipients: ['a@example.invalid'], canDecide: true,
  draft: { subject: 'Workshop', body: 'Reminder', to: ['a@example.invalid'], cc: [], bcc: [], sendAt: null },
};
const queue = ['one', 'two', 'three'].map(id => ({ ...item, id }));
const data: AppData = {
  user: { id: 'me', email: 'user@example.invalid' }, workspaceId: 'studio', canWrite: true,
  noDelivery: false, chatEnabled: false, attention: queue,
  mailboxes: [{ id: 'main', email: 'me@example.invalid', provider: 'test', policy: 'dashboard',
    canEdit: true, status: 'active', notifications: { enabled: false, payloadMode: 'private',
      quietStart: null, quietEnd: null, quietTimezone: null } }],
};
test('Select all only includes permitted, reviewable approvals', () => {
  assert.deepEqual(eligible({ ...data, attention: [item, { ...item, kind: 'failed' },
    { ...item, kind: 'disconnected' }, { ...item, canDecide: false }, { ...item, draft: undefined },
    { ...item, mailboxId: 'other' }, { ...item, canDecide: undefined }] }), [item]);
  assert.deepEqual(eligible({ ...data, canWrite: false }), []);
  assert.deepEqual(eligible({ ...data, noDelivery: undefined }), []);
  for (const change of [{ revision: 3 }, { mailboxId: 'other' }, { createdAt: 'later' }, { id: 'new' }])
    assert.notEqual(selectionKey(item), selectionKey({ ...item, ...change }));
});

for (const action of ['approve', 'reject'] as const) {
  test(action + ' passes exact revisions serially and excludes new arrivals', async () => {
    let current = data;
    const progress: number[] = [];
    const changes: string[] = [];
    let writing = false;
    const total = await decideSelection(eligible(current), action, async change => {
      assert.ok(!writing && canAct(current, change));
      assert.equal(change.action, action);
      assert.equal(change.draft, undefined);
      writing = true;
      await Promise.resolve();
      changes.push(change.id);
      current = { ...current, attention: [...current.attention.filter(a => a.id !== change.id), { ...item, id: 'later' }] };
      writing = false;
      return true;
    }, () => true, n => progress.push(n));
    assert.equal(total, 3);
    assert.deepEqual(changes, ['one', 'two', 'three']);
    assert.deepEqual(progress, [1, 2, 3]);
  });
}

test('revision changes, interruption and uncertain delivery stop remaining writes without retries', async () => {
  for (const failure of ['revision', 'background', 'transport']) {
    let current = data;
    let active = true;
    const calls: string[] = [];
    const done = await decideSelection(eligible(current), 'approve', async change => {
      if (!canAct(current, change)) return false;
      calls.push(change.id);
      if (failure === 'transport' && change.id === 'two') throw new Error('timeout');
      if (failure === 'background') active = false;
      if (failure === 'revision') current = { ...data, attention: [{ ...queue[1], revision: 3 }, queue[2]] };
      return true;
    }, () => active, () => {});
    assert.equal(done, 1);
    assert.deepEqual(calls, failure === 'transport' ? ['one', 'two'] : ['one']);
  }
});
