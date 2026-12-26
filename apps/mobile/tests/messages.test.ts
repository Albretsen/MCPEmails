/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { recipientError, recipientProblem } from '../src/approval/addressUtils.ts';
import { draftProblem, validateDraft, type Draft } from '../src/approval/fixture.ts';
import { sendCard } from '../src/approval/sendSummary.ts';
import type { Detail, Refusal } from '../src/drafts/contract.ts';
import { refusedRecipient } from '../src/drafts/words.ts';
import { isOffline, isOutOfReach } from '../src/ui/offline.ts';
import { titleAndReason } from '../src/ui/undo.ts';

test('a message is a title, and what follows the first sentence is the reason', () => {
  assert.deepEqual(titleAndReason('Not sent. The limit is reached. Try later.'), ['Not sent', 'The limit is reached. Try later.']);
  assert.deepEqual(titleAndReason('Draft rejected'), ['Draft rejected']);
  assert.deepEqual(titleAndReason('Draft rejected.'), ['Draft rejected']);
  assert.deepEqual(titleAndReason('未发送。请重试。'), ['未发送', '请重试。']);
  assert.deepEqual(titleAndReason('Waiting...'), ['Waiting...']);
  // A line of its own is a title as well, and what follows keeps its lines.
  assert.deepEqual(titleAndReason('3 not approved\nChanged since you looked\n2 approved'), ['3 not approved', 'Changed since you looked\n2 approved']);
  assert.deepEqual(titleAndReason('Sending…'), ['Sending…']);
});

test('the phone is offline only when nothing answers, never when it is slow or the server fails', async () => {
  assert.equal(await isOffline(async () => ({ status: 500 })), false);
  assert.equal(await isOffline(async () => { throw new TypeError('Network request failed'); }), true);
  assert.equal(await isOffline((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Aborted')));
  }), 10), false);
});

test('for somebody who waits for an answer, a connection that is too slow is none', async () => {
  assert.equal(await isOutOfReach(async () => ({ status: 500 })), false);
  assert.equal(await isOutOfReach(async () => { throw new TypeError('Network request failed'); }), true);
  // Also when the request can't be stopped.
  assert.equal(await isOutOfReach(() => new Promise(() => {}), 10), true);
});

test('no control waits for a connection, and none is talked about', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file));
  for (const file of files) {
    const source = readFileSync('src/' + file, 'utf8');
    for (const [control] of source.matchAll(/\b(?:disabled|busy|locked)=\{[^{}]*\}/g))
      assert.doesNotMatch(control, /\b(stale|unsure|missed|cut|revalidating|online|offline)\b/, file);
    assert.doesNotMatch(source, /'(You’re offline|Waiting for connection|Updates paused|Couldn’t check your assistants)/, file);
  }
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
