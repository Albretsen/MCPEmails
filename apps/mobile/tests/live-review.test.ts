import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalEdit, canAct, confirmed, reviewDraft } from '../src/settings/approval.ts';
import { sampleSettings } from '../src/settings/presentation.ts';
import { isAppData, isApprovalChange, type AttentionItem } from '../src/settings/contract.ts';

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

test('a message with a kept signature sends back only the person’s own words', () => {
  const uuid = (n: number) => n + '1111111-aaaa-4111-8111-aaaaaaaaaaaa';
  const held: AttentionItem = {
    ...item, id: uuid(1), mailboxId: uuid(2), canDecide: true, draft: { ...draft, body: 'Hello!\nAnn', editable: false },
    edit: { body: 'Hello!', signature: 'Ann', quote: 'When?', files: ['plan.pdf'], fixed: ['subject', 'to'] },
  };
  const box = { ...data.mailboxes[0], id: uuid(2) };
  const live = { ...data, user: { id: uuid(3), email: 'a@example.org' }, workspaceId: uuid(4), noDelivery: false, mailboxes: [box], attention: [held] };
  assert(isAppData(live));
  for (const bad of [{ signature: 'Ann' }, { body: 'x', fixed: 'to' }, { body: 'x', files: [''] }, null])
    assert(!isAppData({ ...live, attention: [{ ...held, edit: bad }] }));
  const change = approvalEdit(held, { ...reviewDraft(held.draft!, 'from@example.org'), summary: 'Bye!\n' });
  assert.equal(change.keep, true);
  assert.equal(change.draft!.body, 'Bye!');
  assert(isApprovalChange(change));
  assert(!isApprovalChange({ ...change, keep: false }));
  assert(canAct(live, change));
  // A draft without a kept part is still sent whole, and a read-only one not at all.
  assert(!('keep' in edit));
  assert(!canAct({ ...live, attention: [{ ...held, edit: undefined }] }, change));
  const saved = { ...held, revision: 2, draft: { ...held.draft!, body: 'Bye!\nAnn' }, edit: { ...held.edit!, body: 'Bye!' } };
  assert(confirmed({ ...live, attention: [saved] }, change));
  assert(!confirmed(live, change));
  assert(!confirmed({ ...live, attention: [{ ...held, revision: 2 }] }, change));
});
