import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AttentionItem } from '../src/settings/contract.ts';
import { createDecisions } from '../src/settings/decisionQueue.ts';
import { mailScope } from '../src/ui/receipt.ts';
import { createUndo } from '../src/ui/undo.ts';

const owner = { userId: 'alex', workspaceId: 'studio', request: async (): Promise<never> => assert.fail('No server calls') };
const item = (id: string, mailboxId: string): AttentionItem => ({
  id, mailboxId, kind: 'approval', revision: 2, createdAt: '2026-01-01T00:00:00Z',
  subject: id, recipients: ['maya@example.com'],
  draft: { subject: id, body: 'Latest text', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null },
});

function phone() {
  const undo = createUndo({ set() {}, clear() {} });
  const decisions = createDecisions({ undo, agreed() {}, trouble() {} });
  const mailboxes = [{ id: 'personal', email: 'alex@example.com' }, { id: 'work', email: 'studio@example.org' }];
  return { undo, decisions, mailboxes };
}

test('an approval receipt remembers the sending inbox and scope after a mailbox refresh', () => {
  const { undo, decisions, mailboxes } = phone();
  const request = item('Booking', 'work');
  assert.ok(decisions.decide({ owner, items: [request], action: 'approve', noDelivery: true }, mailboxes));
  mailboxes[1].email = 'new@example.org';
  undo.showing(mailScope(owner.userId, 'other'));
  assert.equal(undo.get(), undefined);
  undo.showing(mailScope(owner.userId, owner.workspaceId));
  const copy = undo.get()?.receipt?.()[0];
  assert.equal(copy?.from, 'studio@example.org');
  assert.equal(copy?.to, 'maya@example.com');
  assert.equal(copy?.body, 'Latest text');
});

test('batch receipts match each request to its own inbox and never guess a missing sender', () => {
  for (const action of ['approve', 'reject'] as const) {
    const { undo, decisions, mailboxes } = phone();
    const items = [item('A', 'work'), item('B', 'personal'), item('C', 'unknown'), item('D', 'work')];
    assert.ok(decisions.decide({ owner, items, action, noDelivery: true }, mailboxes));
    assert.deepEqual(undo.get()?.receipt?.().map(({ subject, from }) => [subject, from]), [
      ['A', 'studio@example.org'], ['B', 'alex@example.com'], ['C', undefined], ['D', 'studio@example.org'],
    ]);
  }
});
