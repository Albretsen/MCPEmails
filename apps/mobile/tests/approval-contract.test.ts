import assert from 'node:assert/strict';
import test from 'node:test';
import { isApprovalChange, isApprovalDraft } from '../src/settings/contract.ts';

const key = {
  id: '11111111-1111-4111-a111-111111111111', mailboxId: '22222222-2222-4222-a222-222222222222',
  revision: 2, createdAt: '2026-12-16T12:00:00.112305+00:00',
};
const draft = { to: ['a@example.com'], cc: [], bcc: [], subject: 'Hello', body: 'Hi!\nHow are you?', sendAt: null };

test('decisions require the exact draft identity and cannot also change it', () => {
  for (const action of ['approve', 'reject']) {
    assert.ok(isApprovalChange({ ...key, action }));
    for (const invalid of [{ revision: -1 }, { revision: null }, { createdAt: '' }, { mailboxId: 3 },
      { id: '' }, { draft }, { action: 'skip' }, { userId: key.id }]) {
      assert.ok(!isApprovalChange({ ...key, action, ...invalid }));
    }
  }
});

test('edits are complete, bounded drafts with an explicit schedule or null', () => {
  assert.ok(isApprovalChange({ ...key, action: 'edit', draft }));
  assert.ok(isApprovalDraft({ ...draft, sendAt: '2027-01-01T02:30:00.000Z' }));
  for (const invalid of [{ to: [] }, { cc: ['wrong'] }, { bcc: ['a@bad..com'] }, { body: ' ' },
    { sendAt: '2026-12-16' }, { subject: 'Hi\r\nBcc: bad' }, { body: 'a'.repeat(20001) },
    { to: Array(51).fill('a@example.com') }, { hidden: true }]) {
    assert.ok(!isApprovalDraft({ ...draft, ...invalid }));
  }
});
