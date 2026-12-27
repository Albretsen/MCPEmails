import assert from 'node:assert/strict';
import test from 'node:test';
import { listed } from '../src/files/loader.ts';
import { filesLine, loadOriginal, longOriginal, readOriginal, unread, whyUnread, type Original } from '../src/settings/original.ts';

const scope = { userId: 'u', workspaceId: 'w' };
const key = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 2 };
const original = { status: 'ok', moved: false, from_name: null, from_email: 'ann@example.org', date: null, preview: '',
  attachments: [{ filename: 'plan.pdf', size_bytes: null }] };

test('the app asks for the request it shows and nothing else', async () => {
  const sent: unknown[] = [];
  const request = async (path: string, { body }: { body: unknown }) => {
    sent.push([path, body]);
    return { user: { id: 'u' }, workspaceId: 'w', original };
  };
  const { signal } = new AbortController();
  const read = await loadOriginal(request as never, scope, { ...key, extra: 1 } as never, signal);
  assert.ok(read.status === 'ok' && read.from_email === original.from_email);
  assert.deepEqual(sent.splice(0), [['/original', { ...key, workspaceId: 'w' }]]);
  // Its files are asked for the same way, by their place and name.
  const [file] = read.attachments;
  assert.deepEqual([file.name, file.bytes], ['plan.pdf', null]);
  await file.load!(() => {}, signal);
  assert.deepEqual(sent, [['/original', { ...key, workspaceId: 'w', file: { position: 0, name: 'plan.pdf' } }]]);
});

test('an answer for another account is refused', async () => {
  const request = async () => ({ user: { id: 'other' }, workspaceId: 'w', original });
  await assert.rejects(loadOriginal(request as never, scope, key, new AbortController().signal));
});

test('an answer the app cannot read says so instead of showing half an email', () => {
  for (const patch of [{ status: 'later' }, { from_email: 7 }, { moved: undefined }, { preview: null }, { attachments: [{}] }])
    assert.deepEqual(readOriginal({ ...original, ...patch }), unread);
  assert.deepEqual(readOriginal(undefined), unread);
  // A reason from a newer server still explains and never blocks rejecting.
  assert.equal(whyUnread('something_new'), whyUnread('mailbox'));
  assert.notEqual(whyUnread('not_found'), whyUnread('mailbox'));
});

test('the arrow shows only when the short view leaves something out', () => {
  const short = readOriginal({ ...original, preview: 'Invoice 7 is due Friday.' }) as Extract<Original, { status: 'ok' }>;
  assert.equal(longOriginal(short), false);
  assert.equal(longOriginal({ ...short, preview: 'a\nb\nc\nd' }), true);
  assert.equal(longOriginal({ ...short, preview: 'word '.repeat(30) }), true);
  assert.equal(longOriginal({ ...short, attachments: listed([{ name: 'a-much-longer-name-than-fits.pdf', bytes: 9 }]) }), true);
  // Each of several files can be opened, on a row of its own.
  assert.equal(longOriginal({ ...short, attachments: listed([{ name: 'a.pdf' }, { name: 'b.pdf' }]) }), true);
  assert.equal(longOriginal(short, 2.5), true);
});

test('several files are counted on one line, and a single one keeps its name', () => {
  assert.equal(filesLine([]), '');
  assert.equal(filesLine([{ name: 'Offer 1042.pdf', bytes: 23_000 }]), 'Offer 1042.pdf · 23 KB');
  assert.equal(filesLine([{ name: 'a.pdf', bytes: 1_200_000 }, { name: 'b.jpg', bytes: 526_000 }]), '2 files · 1.7 MB');
  // A sum that leaves one out would be wrong.
  assert.equal(filesLine([{ name: 'a.pdf', bytes: 1_200_000 }, { name: 'b.jpg', bytes: null }]), '2 files');
});
