import assert from 'node:assert/strict';
import test from 'node:test';
import { bannerFrame, finishBanner } from '../src/notifications/bannerTransition.ts';
import { foregroundArrivals } from '../src/notifications/foreground.ts';
import { resolveReview } from '../src/notifications/review.ts';
import type { AttentionItem } from '../src/settings/contract.ts';
import { sampleSettings } from '../src/settings/presentation.ts';

const now = Date.parse('2026-12-16T14:00:00Z');
function approval(seconds: number): AttentionItem {
  return { id: 'a', createdAt: new Date(now + seconds * 1000).toISOString(), revision: 1,
    canDecide: true, kind: 'approval', mailboxId: 'personal', subject: 'Review', recipients: ['to@example.org'],
    draft: { subject: 'Review', body: 'Example', to: ['to@example.org'], cc: [], bcc: [], sendAt: null } };
}

test('foreground alerts bind to the new incarnation, survive refresh, and never replay for edits', () => {
  const data = sampleSettings();
  const initial = { ...data, attention: [approval(-60)] };
  const next = foregroundArrivals();
  assert.equal(next(initial, false, now), undefined);
  const arrived = { ...data, attention: [approval(-2)] };
  const ref = next(arrived, false, now);
  assert.equal(resolveReview(ref, arrived)?.id, 'a');
  assert.equal(next(arrived, false, now), undefined);
  const edited = { ...data, attention: [{ ...approval(-2), revision: 2 }] };
  assert.equal(resolveReview(ref, edited), undefined);
  assert.equal(next(edited, false, now), undefined);
  assert.equal(next(data, false, now), undefined);
  assert.equal(next(arrived, false, now), undefined);
  assert.equal(next({ ...data, attention: [approval(0)] }, false, now)?.id, 'a');
});

test('first load, resume, account changes, backfilled history and nonactionable rows are silent', () => {
  const next = foregroundArrivals();
  const data = sampleSettings();
  next(data);
  const snapshot = { ...data, attention: [
    approval(-3600), { ...approval(-4), kind: 'failed' as const },
    { ...approval(-3), canDecide: false }, { ...approval(-2), draft: undefined },
  ] };
  assert.equal(next(snapshot, false, now), undefined);
  assert.equal(next({ ...data, attention: [approval(-1)] }, true, now), undefined);
  assert.equal(next({ ...data, workspaceId: 'other', attention: [approval(0)] }, false, now), undefined);
  assert.equal(next({ ...data, user: { ...data.user, id: 'b' }, workspaceId: 'other', attention: [approval(1)] }, false, now), undefined);
});

test('a batch announces only the newest eligible request', () => {
  const next = foregroundArrivals();
  const data = sampleSettings();
  next(data);
  const batch = { ...data, attention: [approval(-2), { ...approval(0), id: 'newest' }] };
  assert.equal(next(batch, false, now)?.id, 'newest');
  assert.equal(next(batch, false, now), undefined);
});

test('a resolved approval loses its banner on the first snapshot without it and cannot replay', () => {
  const next = foregroundArrivals();
  const empty = { ...sampleSettings(), attention: [] };
  next(empty);
  const live = { ...empty, attention: [approval(-1)] };
  const ref = next(live, false, now);
  assert.ok(resolveReview(ref, live));
  assert.equal(resolveReview(ref, empty), undefined);
  assert.equal(next(empty, false, now), undefined);
  assert.equal(next(live, false, now), undefined);
});

test('timeout, manual dismissal and remote resolution keep an inert card until exit completes', () => {
  const card = { key: 'first', subject: 'Example' };
  assert.deepEqual(bannerFrame(undefined, card, false), { shown: card, leaving: false });
  const exit = bannerFrame(card, undefined, false);
  assert.deepEqual(exit, { shown: card, leaving: true });
  const done = finishBanner(exit.shown, card.key);
  assert.deepEqual(bannerFrame(done, undefined, false), { shown: undefined, leaving: false });
});

test('replacement waits for the old exit, coalesces bursts and ignores stale completions', () => {
  const first = { key: 'first' }, second = { key: 'second' }, last = { key: 'last' };
  const exit = bannerFrame(first, second, false);
  assert.deepEqual(exit, { shown: first, leaving: true });
  assert.deepEqual(bannerFrame(exit.shown, last, false), exit);
  const done = finishBanner(exit.shown, first.key);
  assert.deepEqual(bannerFrame(done, last, false), { shown: last, leaving: false });
  assert.equal(finishBanner(last, first.key), last);
});

test('reduced motion dismisses or replaces immediately and privacy changes update in place', () => {
  const rich = { key: 'first', subject: 'Example' };
  const generic = { key: 'first' }, next = { key: 'second' };
  assert.deepEqual(bannerFrame(rich, generic, false), { shown: generic, leaving: false });
  assert.deepEqual(bannerFrame(rich, next, true), { shown: next, leaving: false });
  assert.deepEqual(bannerFrame(rich, undefined, true), { shown: undefined, leaving: false });
});
