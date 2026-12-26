import assert from 'node:assert/strict';
import test from 'node:test';
import { encodedSize, filesConfirmed, maxBytes, maxWithNew, previewMatches, validFiles } from '../src/approval/attachmentProtocol.ts';
import { isApprovalChange, isApprovalDraft } from '../src/settings/contract.ts';
import { approvalEdit, canAct, confirmed, reviewDraft } from '../src/settings/approval.ts';
import { sampleSettings } from '../src/settings/presentation.ts';

const meta = { id: '0', name: 'Message.txt', mime: 'text/plain', size: 2 };
const upload = { name: 'Greeting.txt', mime: 'text/plain', bytes: new TextEncoder().encode('Hi') };
const draft = {
  to: ['a@example.com'], cc: [], bcc: [], subject: 'Hello', body: 'See attached.', sendAt: null,
  attachments: [meta], editable: true,
};
const item = {
  kind: 'approval' as const, id: '11111111-1111-4111-a111-111111111111', mailboxId: '22222222-2222-4222-a222-222222222222',
  revision: 1, createdAt: '2026-12-16T08:00:00Z', subject: draft.subject, recipients: draft.to, draft, canDecide: true,
};
const data = { ...sampleSettings(), attention: [item], noDelivery: false };
const review = reviewDraft(draft, 'from@example.com');
const edit = approvalEdit(item, review, [meta, upload]);
const approve = { ...edit, action: 'approve' as const, draft: undefined };

test('reviews contain only metadata and edits include retained references plus new uploads', () => {
  assert.deepEqual(review.attachments, [meta.name]);
  assert.ok(isApprovalDraft(draft));
  assert.ok(!isApprovalDraft({ ...draft, attachments: [upload] }));
  assert.ok(isApprovalChange(edit));
  assert.ok(!isApprovalChange({ ...edit, draft: { ...edit.draft, editable: true } }));
  assert.ok(!confirmed({ ...data, attention: [{ ...item, revision: 2 }] }, edit));
  const next = { ...meta, name: upload.name, id: '1' };
  assert.ok(confirmed({ ...data, attention: [{ ...item, draft: { ...draft, attachments: [meta, next] }, revision: 2 }] }, edit));
  assert.ok(filesConfirmed([{ ...next, id: '0' }], [next]));
});

test('file safety, aggregate limits and download metadata checks', () => {
  assert.equal(encodedSize('SGk='), 2);
  const file = { name: meta.name, mime: meta.mime, base64: 'SGk=' };
  assert.ok(previewMatches(meta, file));
  for (const other of [{ ...file, name: 'Greeting.txt' }, { ...file, mime: 'image/png' }, { ...file, base64: 'YQ==' }, { ...file, base64: '???=' }, { ...file, more: 1 }, upload, null])
    assert.ok(!previewMatches(meta, other));
  for (const name of ['.file', 'x.html', 'A.exe', 'X.svg', '../file.txt', 'evil\u202etxt', 'test:doc']) {
    assert.ok(!validFiles([{ ...meta, name }]));
  }
  assert.ok(!validFiles([meta, { ...meta, name: 'message.txt', id: '1' }]));
  assert.ok(validFiles([{ ...meta, size: maxBytes }]));
  assert.ok(!validFiles([{ ...meta, size: maxBytes + 1 }]));
  // With one that the server doesn't have yet it is less, for all of them together.
  for (const added of [upload, { ...meta, id: 'local:1', name: 'Waiting.txt' }]) {
    assert.ok(validFiles([{ ...meta, size: maxWithNew - 2 }, added], true));
    assert.ok(!validFiles([added, { ...meta, size: maxWithNew - 1 }], true));
  }
  assert.ok(!validFiles(Array.from({ length: 11 }, (_, index) => ({ ...meta, name: index + '.txt', id: String(index) }))));
  for (const bytes of [new Uint8Array(), 'SGk=', undefined]) assert.ok(!validFiles([{ ...upload, bytes }], true));
  assert.ok(!validFiles([{ ...meta, bytes: upload.bytes }], true));
});

test('live actions require explicit per-draft access in addition to workspace permission', () => {
  assert.ok(canAct(data, approve));
  assert.ok(canAct(data, edit));
  assert.ok(!canAct({ ...data, attention: [{ ...item, canDecide: false }] }, approve));
  assert.ok(!canAct({ ...data, attention: [{ ...item, canDecide: undefined }] }, approve));
  assert.ok(!canAct({ ...data, attention: [{ ...item, draft: { ...draft, editable: false } }] }, edit));
  assert.ok(!canAct({ ...data, canWrite: false }, approve));
});
