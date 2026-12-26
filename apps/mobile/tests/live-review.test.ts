import assert from 'node:assert/strict';
import test from 'node:test';
import { hosted } from '../src/auth/accountTransport.ts';
import { approvalEdit, canAct, checkDraft, confirmed, reviewDraft, sameEdit, unsaved, unsavedMessage } from '../src/settings/approval.ts';
import { namedOnce, withoutNames } from '../src/files/server.ts';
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

test('edit must return a later revision and exact content, decision must remove request', () => {
  assert(!confirmed(data, edit));
  const saved = { ...item, revision: 2 };
  assert(confirmed({ ...data, attention: [saved] }, edit));
  assert(!confirmed({ ...data, attention: [{ ...saved, draft: { ...draft, bcc: [] } }] }, edit));
  // A saved draft passes through a version of its own on the way.
  assert(confirmed({ ...data, attention: [{ ...saved, revision: 3 }] }, edit));
  assert(!confirmed({ ...data, attention: [{ ...saved, revision: 3, createdAt: 'new' }] }, edit));
  assert(!confirmed({ ...data, attention: [{ ...saved, revision: 3, draft: { ...draft, body: 'Other' } }] }, edit));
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

test('files with rows of their own are not named in the text as well', () => {
  const files = [{ name: 'plan.pdf', bytes: 9 }, { name: 'News: May, June.html', bytes: null }];
  const line = 'Vedlegg: plan.pdf, News: May, June.html';
  const listed = (body: string, notes = [line]) => ({ ...item, files, notes, draft: { ...draft, attachments: [], body } });
  const shown = (row: typeof item) => namedOnce(row).draft!.body;
  assert.equal(shown(listed(line + '\n\nHello\n\n\n\n' + line)), 'Hello\n\n\n\n' + line);
  assert.equal(shown(listed('Replies go to: a@example.org\n' + line + '\n\nHello', ['Replies go to: a@example.org', line])), 'Replies go to: a@example.org\n\nHello');
  // An email without words can be approved, and so has some to show.
  assert.equal(shown(listed(line)), line);
  // A file can be called like the address for replies. That address stays.
  const replies = 'Replies go to: desk@example.com', called = 'Attachments: desk@example.com';
  assert.equal(shown({ ...listed(replies + '\n' + called + '\n\nHello', [replies, called]), files: [{ name: 'desk@example.com', bytes: 9 }] }), replies + '\n\nHello');
  // The names stay where nothing else shows them, and where they are the sender's own words.
  assert.equal(shown({ ...listed(line + '\n\nHello'), files: undefined }), line + '\n\nHello');
  assert.equal(shown(listed(line + '\n\nHello', [])), line + '\n\nHello');
  // The same above the look of the email, where these notes can stand alone.
  assert.equal(withoutNames(listed(line + '\n\nHello'), 'Sent from: b@example.org\n' + line), 'Sent from: b@example.org');
  assert.equal(withoutNames(listed(line + '\n\nHello'), line), '');
});

test('an edit that was not saved says why, and typed text only goes into a version with the same kept parts', () => {
  const held = { ...item, edit: { body: 'Hello', signature: 'Ann' } };
  const later = { ...held, revision: 2, edit: { body: 'Other words', signature: 'Ann' } };
  assert(sameEdit(held, later));
  for (const now of [{ ...later, edit: { body: 'x', signature: 'Bo' } }, { ...later, edit: undefined }]) {
    assert(!sameEdit(held, now));
    assert.equal(unsaved({ status: 409, reason: 'changed' }, held, now), 'replaced');
  }
  assert.equal(unsaved({ status: 409, reason: 'changed' }, held, later), 'changed');
  assert.equal(unsaved({ status: 409 }, held), 'gone');
  assert.equal(unsaved({ status: 409, reason: 'locked' }, held, { ...later, edit: undefined }), 'locked');
  assert.equal(unsaved({ status: 409, reason: 'draft_gone' }, held, held), 'draft_gone');
  assert.equal(unsaved({ status: 400 }, held, held), 'invalid');
  // True of every version of the request, so that comes first.
  assert.equal(unsaved({ status: 413 }, held, later), 'too_large');
  assert.equal(unsaved({ status: 503 }, held, held), 'unknown');
  assert.equal(unsaved(undefined, held, held), 'unknown');
  const messages = (['changed', 'replaced', 'gone', 'expired', 'draft_gone', 'locked', 'too_large', 'invalid', 'unknown'] as const).map(why => unsavedMessage(why).join());
  assert.equal(new Set(messages).size, messages.length);
});

test('a saved draft is checked by its shown version, and an unknown answer changes nothing', async () => {
  const sent: unknown[] = [];
  let status: unknown = 'changed';
  const request = async (path: string, { body }: { body: unknown }) => {
    sent.push([path, body]);
    return { user: { id: 'u' }, workspaceId: 'w', status };
  };
  const ask = () => checkDraft(request as never, { userId: 'u', workspaceId: 'w' }, item, new AbortController().signal);
  assert.equal(await ask(), 'changed');
  assert.deepEqual(sent, [['/held', { id, mailboxId, createdAt, revision: 1, workspaceId: 'w' }]]);
  status = 'gone';
  assert.equal(await ask(), 'gone');
  status = 'later';
  assert.equal(await ask(), 'same');
});

test('a refused edit keeps the session and carries the reason, from the real server only', async () => {
  let marked = true;
  let lost = 0;
  const transport: typeof fetch = async (url, init) => {
    const signed = new Headers(init?.headers).has('authorization');
    const reply = Response.json({ error: 'Mobile request unavailable', reason: 'locked' }, {
      status: signed ? 409 : 401, headers: !signed || marked ? { 'x-mcpemails-mobile': 'settings-v1' } : {},
    });
    Object.defineProperty(reply, 'url', { value: String(url) });
    return reply;
  };
  // The second path is where an expired request is put back up for the edit.
  for (const path of ['/settings/approval', '/settings']) {
    const run = () => hosted(transport, 'person', 'test', () => true, path, { method: 'PATCH', body: {} }, () => { lost++; });
    marked = true;
    await assert.rejects(run(), { status: 409, reason: 'locked' });
    marked = false;
    await assert.rejects(run(), error => !('status' in (error as object)));
  }
  assert.equal(lost, 0);
});
