import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { blockedEdit, inlineEdit, stillIntended, whole } from '../src/approval/inlineEdit.ts';
import type { Draft } from '../src/approval/fixture.ts';

const draft: Draft = { title: 'Meet', summary: 'When?', recipient: 'test@example.org', mailbox: 'me@example.org',
  cc: '', bcc: '', attachments: [], scheduled: null };
const receipt = { id: 'one', revision: 2 };

test('an untouched request, even after address normalization, creates no revision', async () => {
  const writer = inlineEdit(draft);
  writer.change(next => ({ ...next, recipient: 'test@example.org, ' }));
  assert.equal(writer.get().dirty, false);
  assert.equal(await writer.flush(async () => assert.fail('unexpected write')), undefined);
  assert.deepEqual(whole({ ...draft, title: 'One\nTwo', files: [] }), { ...draft, title: 'One Two' });
});

test('save on blur and immediate approval share one snapshot, but later input needs its own revision', async () => {
  const writer = inlineEdit(draft);
  const writing = Promise.withResolvers<typeof receipt>();
  const sent: Draft[] = [];
  writer.change(now => ({ ...now, summary: 'First' }));
  const first = writer.flush(async next => { sent.push(next); return writing.promise; });
  assert.equal(writer.flush(async () => assert.fail('duplicate write')), first);
  writer.change(now => ({ ...now, summary: 'Second' }));
  writing.resolve(receipt);
  assert.equal(await first, undefined, 'no decision about the previous text');
  assert.equal(writer.get().dirty, true);
  const last = { ...receipt, revision: 3 };
  assert.equal(await writer.flush(async next => { sent.push(next); return last; }), last);
  assert.deepEqual(sent.map(value => value.summary), ['First', 'Second']);
  assert.equal(writer.get().dirty, false);
});

test('a failed save, including one restored after a lock, is never retried over a conflict without consent', async () => {
  const writer = inlineEdit(draft, { ...draft, title: 'My text' }, 'changed');
  writer.change(next => ({ ...next, summary: 'Extra' }));
  const save = async () => assert.fail('silent overwrite');
  assert.equal(await writer.flush(save), undefined);
  assert.equal(writer.get().why, 'changed');
  assert.equal(await writer.flush(async (next, renew) => {
    assert.equal(renew, false);
    assert.equal(next.summary, 'Extra');
    return receipt;
  }, undefined, true), receipt);
  writer.refused('replaced');
  assert.equal(await writer.flush(save), undefined);
  assert.equal(writer.get().dirty, true);
});

test('incomplete or out-of-domain recipients and blank content are kept locally until valid', async () => {
  const writer = inlineEdit(draft);
  for (const change of [{ recipient: 'bad@' }, { cc: 'outside@example.net' }, { title: ' ' }, { summary: '' }]) {
    writer.change(() => ({ ...draft, ...change }));
    assert.equal(await writer.flush(async () => assert.fail('invalid change queued'), 'example.org'), undefined);
    assert.equal(writer.get().problem?.field, Object.keys(change)[0]);
  }
  writer.change(() => ({ ...draft, summary: 'Complete' }));
  assert.equal(await writer.flush(async () => receipt), receipt);
});

test('expiry and transport failures preserve the text and require an explicit retry', async () => {
  const writer = inlineEdit(draft, { ...draft, summary: 'Still here' });
  assert.equal(await writer.flush(async () => { throw Error('offline'); }), undefined);
  assert.equal(writer.get().why, 'unknown');
  assert.equal(await writer.flush(async () => 'expired', undefined, true), undefined);
  assert.equal(await writer.flush(async () => assert.fail('unrequested renewal')), undefined);
  assert.equal(await writer.flush(async (next, renew) => {
    assert.equal(renew, true);
    assert.equal(next.summary, 'Still here');
    return receipt;
  }, undefined, true), receipt);
});

test('losing edit access during input leaves a copy and a discard path instead of blocking Back', () => {
  assert.equal(blockedEdit(true, false, false), 'locked');
  assert.equal(blockedEdit(true, false, true), 'expired');
  assert.equal(blockedEdit(false, false, false), undefined);
  assert.equal(blockedEdit(true, true, false, 'changed'), 'changed');
});

test('a read-only request keeps copy and recovery controls outside the touch-disabled fields', () => {
  const sheet = readFileSync(new URL('../src/approval/Sheets.tsx', import.meta.url), 'utf8');
  assert.match(sheet, /\{!editable && notice\}\s*<EmailFields/);
  assert.match(sheet, /const notice = reason && <View[^>]+pointerEvents=\{locked \?/);
  assert.match(sheet, /note=\{<>\{editable && notice\}/);
});

test('leaving the page or receiving further input cancels a decision waiting for a save', () => {
  assert.ok(stillIntended(1, 1, draft, draft));
  assert.ok(!stillIntended(1, 2, draft, draft));
  assert.ok(!stillIntended(1, 1, draft, { ...draft }));
});
