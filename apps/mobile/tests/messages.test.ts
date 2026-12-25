/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { recipientError, recipientProblem } from '../src/approval/addressUtils.ts';
import { draftProblem, validateDraft, type Draft } from '../src/approval/fixture.ts';
import { sendCard } from '../src/approval/sendSummary.ts';
import type { Detail, Refusal } from '../src/drafts/contract.ts';
import { refusedRecipient } from '../src/drafts/words.ts';
import { isOffline } from '../src/ui/offline.ts';
import { createTopPlace, titleAndReason } from '../src/ui/topPlace.ts';

test('one message at the top at a time, and an approval request goes before the rest', () => {
  const place = createTopPlace();
  const [a, b, request] = [Symbol(), Symbol(), Symbol()];
  let changes = 0;
  const stop = place.subscribe(() => { changes++; });
  const leaveA = place.join(a);
  const leaveB = place.join(b);
  assert.deepEqual([place.has(a), place.has(b)], [true, false]);
  const leave = place.join(request, true);
  assert.deepEqual([place.has(a), place.has(request)], [false, true]);
  leave();
  assert.ok(place.has(a));
  leaveA();
  assert.ok(place.has(b));
  leaveB();
  assert.ok(!place.has(b));
  assert.equal(changes, 6);
  stop();
});

test('a message is a title, and what follows the first sentence is the reason', () => {
  assert.deepEqual(titleAndReason('Not sent. The limit is reached. Try later.'), ['Not sent', 'The limit is reached. Try later.']);
  assert.deepEqual(titleAndReason('Draft rejected'), ['Draft rejected']);
  assert.deepEqual(titleAndReason('Draft rejected.'), ['Draft rejected']);
  assert.deepEqual(titleAndReason('未发送。请重试。'), ['未发送', '请重试。']);
  assert.deepEqual(titleAndReason('Waiting...'), ['Waiting...']);
});

test('the phone is offline only when nothing answers, never when it is slow or the server fails', async () => {
  assert.equal(await isOffline(async () => ({ status: 500 })), false);
  assert.equal(await isOffline(async () => { throw new TypeError('Network request failed'); }), true);
  assert.equal(await isOffline((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Aborted')));
  }), 10), false);
});

const draft: Draft = { title: 'Plan', summary: 'Hi', mailbox: 'me@example.com', recipient: 'maya@example.com', cc: '', bcc: '', scheduled: null, attachments: [] };

test('a draft that can’t be sent names the field, the address and the reason', () => {
  assert.equal(draftProblem(draft), null);
  assert.deepEqual(recipientProblem({ ...draft, cc: 'sam@example.com, theo@example' }),
    { field: 'cc', address: 'theo@example', reason: 'Check the spelling of this address.' });
  assert.deepEqual(draftProblem({ ...draft, bcc: 'MAYA@example.com' }),
    { field: 'bcc', address: 'MAYA@example.com', reason: 'Use each recipient only once.' });
  assert.equal(draftProblem({ ...draft, recipient: '' })?.field, 'recipient');
  assert.equal(draftProblem({ ...draft, scheduled: '2020-01-01T10:00:00.000Z' })?.field, 'scheduled');
  assert.equal(draftProblem({ ...draft, title: ' ' })?.field, 'title');
  assert.equal(draftProblem({ ...draft, summary: '' })?.field, 'summary');
  assert.equal(draftProblem({ ...draft, title: '', summary: '', recipient: '' }, true), null);
  // The one-line form, for lists, finds the same things.
  for (const change of [{ cc: 'theo@example' }, { bcc: 'maya@example.com' }, { recipient: '' }, { title: '' }, {}])
    assert.equal(!!validateDraft({ ...draft, ...change }), !!draftProblem({ ...draft, ...change }));
  assert.match(recipientError({ ...draft, cc: 'theo@example' })!, /Cc/);
});

test('the card in a question names the sender and everyone who gets the email', () => {
  const card = sendCard({ ...draft, cc: 'sam@example.com' });
  assert.equal(card.subject, 'Plan');
  assert.equal(card.detail, 'From me@example.com\nTo maya@example.com\nCc sam@example.com');
});

test('a refused address is marked in place, and every other reason goes above the button', () => {
  const refused = (detail: Detail, reason: Refusal = 'recipients') => ({ status: 'refused' as const, reason, detail });
  const marked = refusedRecipient(refused({ code: 'recipient_refused', address: 'theo@example.com', said: 'No such user' }))!;
  assert.equal(marked.address, 'theo@example.com');
  assert.match(marked.reason, /theo@example\.com/);
  assert.match(marked.said!, /No such user/);
  assert.equal(refusedRecipient(refused({ code: 'recipient_refused' })), undefined);
  // The sender can also be the one who gets it.
  assert.equal(refusedRecipient(refused({ code: 'sender_refused', address: 'me@example.com' }, 'provider')), undefined);
  assert.equal(refusedRecipient(refused({ code: 'offline' }, 'unavailable')), undefined);
  assert.equal(refusedRecipient({ status: 'uncertain' }), undefined);
});

test('no old style of error is left', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx'));
  for (const file of files) {
    const source = readFileSync('src/' + file, 'utf8');
    assert.doesNotMatch(source, /AuthNotice/, file);
    assert.doesNotMatch(source, /gearshape/, file);
    // A red sentence of its own. ErrorText is the only one.
    if (file !== 'ui/Air.tsx') assert.doesNotMatch(source, /<Text accessibilityRole="alert"[^>]*air\.error/, file);
  }
});
