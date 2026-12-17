import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalEdit, canAct, confirmed, reviewDraft } from '../src/settings/approval.ts';
import { sampleSettings } from '../src/settings/presentation.ts';
import type { AttentionItem } from '../src/settings/contract.ts';

const id = 'request', mailboxId = 'personal', createdAt = '2026-01-01T11:00:00.000Z';
const draft = {
  subject: 'Plans', to: ['a@example.org', 'b@example.org'], cc: ['c@example.org'], bcc: ['d@example.org'],
  body: 'Hello!\n\nSee you there.', sendAt: '2031-02-01T12:00:00.000Z',
};
const item: AttentionItem = {
  id, mailboxId, kind: 'approval', revision: 1, createdAt, draft, subject: draft.subject, recipients: draft.to,
};
const data = { ...sampleSettings(), attention: [item] };
const edit = approvalEdit(item, reviewDraft(draft, 'from@example.org'));

test('live review retains recipients, body and schedule and binds changes to one version', () => {
  assert.deepEqual(edit.draft, draft);
  assert(canAct(data, edit));
  assert(!canAct({ ...data, canWrite: false }, edit));
  for (const patch of [{ createdAt: 'new' }, { revision: 2 }, { mailboxId: 'other' }, { id: 'other' }]) {
    assert(!canAct(data, { ...edit, ...patch }));
  }
});

test('edit must return the next revision and exact content, decision must remove request', () => {
  assert(!confirmed(data, edit));
  const saved = { ...item, revision: 2 };
  assert(confirmed({ ...data, attention: [saved] }, edit));
  assert(!confirmed({ ...data, attention: [{ ...saved, draft: { ...draft, bcc: [] } }] }, edit));
  const approve = { id, mailboxId, revision: 1, createdAt, action: 'approve' as const };
  assert(!confirmed(data, approve));
  assert(confirmed({ ...data, attention: [] }, approve));
});
