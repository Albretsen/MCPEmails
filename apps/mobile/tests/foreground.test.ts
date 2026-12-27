import assert from 'node:assert/strict';
import test from 'node:test';
import { bannerFrame, finishBanner, remainingBannerTime, takeLease, thrown, topBannerLayer, type Banner, type Lease } from '../src/notifications/bannerTransition.ts';
import { addNews, dropNews, foregroundArrivals, newsCard, newsRows, noNews, reviewRef, bannerScope, bannerTarget, unseen } from '../src/notifications/foreground.ts';
import { resolveReview } from '../src/notifications/review.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';
import { sampleSettings } from '../src/settings/presentation.ts';

const now = Date.parse('2026-12-16T14:00:00Z');
function approval(seconds: number): AttentionItem {
  return { id: 'a', createdAt: new Date(now + seconds * 1000).toISOString(), revision: 1,
    canDecide: true, kind: 'approval', mailboxId: 'personal', subject: 'Review', recipients: ['to@example.org'],
    draft: { subject: 'Review', body: 'Example', to: ['to@example.org'], cc: [], bcc: [], sendAt: null } };
}
const card = (key: string, change: Partial<Banner> = {}): Banner => ({ key, count: 1, title: 'New request', line: 'Example', ...change });

test('foreground alerts bind to the new incarnation, survive refresh, and never replay for edits', () => {
  const data = sampleSettings();
  const initial = { ...data, attention: [approval(-60)] };
  const next = foregroundArrivals();
  assert.deepEqual(next(initial, false, now), []);
  const arrived = { ...data, attention: [approval(-2)] };
  const [ref] = next(arrived, false, now);
  assert.equal(resolveReview(ref, arrived)?.id, 'a');
  assert.deepEqual(next(arrived, false, now), []);
  const edited = { ...data, attention: [{ ...approval(-2), revision: 2 }] };
  assert.equal(resolveReview(ref, edited), undefined);
  assert.deepEqual(next(edited, false, now), []);
  assert.deepEqual(next(data, false, now), []);
  assert.deepEqual(next(arrived, false, now), []);
  assert.deepEqual(next({ ...data, attention: [approval(0)] }, false, now).map(({ id }) => id), ['a']);
});

test('first load, resume, account changes, backfilled history and nonactionable rows are silent', () => {
  const next = foregroundArrivals();
  const data = sampleSettings();
  next(data);
  const snapshot = { ...data, attention: [
    approval(-3600), { ...approval(-4), kind: 'failed' as const },
    { ...approval(-3), canDecide: false }, { ...approval(-2), draft: undefined },
  ] };
  assert.deepEqual(next(snapshot, false, now), []);
  assert.deepEqual(next({ ...data, attention: [approval(-1)] }, true, now), []);
  assert.deepEqual(next({ ...data, workspaceId: 'other', attention: [approval(0)] }, false, now), []);
  assert.deepEqual(next({ ...data, user: { ...data.user, id: 'b' }, workspaceId: 'other', attention: [approval(1)] }, false, now), []);
});

test('a batch comes whole, oldest first, and once', () => {
  const next = foregroundArrivals();
  const data = sampleSettings();
  next(data);
  const batch = { ...data, attention: [{ ...approval(0), id: 'newest' }, approval(-2)] };
  assert.deepEqual(next(batch, false, now).map(({ id }) => id), ['a', 'newest']);
  assert.deepEqual(next(batch, false, now), []);
});

test('several quick requests are one card, which follows what still waits', () => {
  const next = foregroundArrivals();
  const data: AppData = { ...sampleSettings(), attention: [] };
  next(data);
  const with_ = (...rows: AttentionItem[]) => ({ ...data, attention: rows });
  const [a, b, c] = ['a', 'b', 'c'].map((id, at) => ({ ...approval(at - 5), id, subject: 'Subject ' + id }));
  let news = noNews;
  const see = (snapshot: AppData) => {
    news = addNews(news, next(snapshot, false, now), snapshot);
    return newsCard(news.batch, newsRows(news, snapshot), snapshot);
  };
  assert.equal(see(data), undefined);
  const one = see(with_(a))!;
  assert.deepEqual([one.count, one.title, one.line], [1, 'New request', 'Subject a']);
  const three = see(with_(c, b, a))!;
  assert.deepEqual([three.count, three.title, three.line, three.inbox], [3, '3 new requests', 'Subject c · Subject b · Subject a', undefined]);
  assert.equal(three.key, one.key, 'the same card, not one after the other');
  assert.equal(news, addNews(news, [], with_(c, b, a)), 'a check that brings nothing changes nothing');
  assert.equal(see(with_(c, a))?.count, 2, 'one was handled somewhere else');
  assert.deepEqual([see(with_(c))?.line, news.refs.length], ['Subject c', 1]);
  assert.equal(see(data), undefined);
  assert.notEqual(see(with_({ ...b, createdAt: approval(0).createdAt }))?.key, one.key, 'a new card, that rings again');
});

test('a request that was opened leaves the card, and closing it takes all of them', () => {
  const data: AppData = { ...sampleSettings(), attention: ['a', 'b'].map(id => ({ ...approval(-1), id })) };
  const news = addNews(noNews, data.attention.map(row => reviewRef(data, row)), data);
  assert.deepEqual(dropNews(news, 'a').refs.map(({ id }) => id), ['b']);
  assert.equal(dropNews(news, 'other'), news);
  assert.deepEqual(dropNews(news), { batch: news.batch, refs: [] });
  assert.equal(dropNews(dropNews(news)).batch, news.batch);
});

test('what is on screen is no news: the open request, and all of them in the list with its first row in sight', () => {
  const data: AppData = { ...sampleSettings(), attention: [{ ...approval(-1), id: 'b' }, approval(-2)] };
  const news = addNews(noNews, data.attention.map(row => reviewRef(data, row)), data);
  const left = (...on: [Parameters<typeof unseen>[1], boolean]) => unseen(news, ...on).refs.map(({ id }) => id);
  assert.deepEqual(left({ name: 'Request', params: { id: 'a' } }, true), ['b']);
  assert.deepEqual(left({ name: 'Feed' }, true), []);
  // Further down, or below a question, the row came where nobody saw it.
  assert.deepEqual(left({ name: 'Feed' }, false), ['b', 'a']);
  for (const name of ['DraftList', 'Timeline', 'Settings', 'History']) assert.equal(unseen(news, { name }, true), news, name);
  assert.equal(unseen(news, undefined, true), news);
});

test('the card never shows a request this person can’t decide, a changed one or one from elsewhere', () => {
  const row = approval(-1);
  const data: AppData = { ...sampleSettings(), attention: [row] };
  const news = addNews(noNews, [reviewRef(data, row)], data);
  assert.equal(newsRows(news, data).length, 1);
  for (const change of [{ canWrite: false }, { workspaceId: 'other' }, { user: { ...data.user, id: 'other' } }, { attention: [] },
    { attention: [{ ...row, revision: 2 }] }, { attention: [{ ...row, canDecide: false }] }, { attention: [{ ...row, draft: undefined }] }])
    assert.deepEqual(newsRows(news, { ...data, ...change }), []);
});

test('the card says who asks and for what, and which inbox only when there are more', () => {
  const box = sampleSettings().mailboxes[0];
  const inboxes = [{ ...box, id: 'personal', email: 'me@example.com' }, { ...box, id: 'work', email: 'work@example.com' }];
  const say = (change: Partial<AttentionItem>, mailboxes = inboxes) => {
    const { title, line, inbox } = newsCard(1, [{ ...approval(-1), ...change }], { mailboxes })!;
    return [title, line, inbox];
  };
  assert.deepEqual(say({ assistant: 'Claude' }), ['Claude wants to send an email', 'Review', 'me@example.com']);
  assert.deepEqual(say({ assistant: 'Claude' }, inboxes.slice(0, 1)), ['Claude wants to send an email', 'Review', undefined]);
  assert.deepEqual(say({ mailboxId: 'work', subject: ' ' }), ['New request', 'No subject', 'work@example.com']);
  assert.equal(newsCard(1, [], { mailboxes: inboxes }), undefined);
});

test('a card that waited for a form comes back as the same one, with time left to read it', () => {
  let lease: Lease | undefined;
  const take = (key: string, count = 1) => {
    const taken = takeLease(lease, { key, count });
    lease = taken.lease;
    return [taken.first, taken.more];
  };
  assert.deepEqual(take('1'), [true, true], 'the phone vibrates once');
  lease!.used = 6000;
  assert.deepEqual(take('1'), [false, false]);
  assert.equal(remainingBannerTime(lease!.used, 6500), 3000);
  assert.deepEqual(take('1', 2), [false, true]);
  assert.equal(remainingBannerTime(lease!.used, 6500), 6500, 'another request starts the time over');
  lease!.used = 2000;
  assert.deepEqual(take('1', 1), [false, false], 'one less is nothing new');
  assert.equal(remainingBannerTime(lease!.used, 6500), 4500);
  assert.deepEqual(take('1', 2), [false, true]);
  assert.deepEqual(take('2'), [true, true]);
});

test('the card goes where it is thrown, up or to a side, and comes back from anything less', () => {
  const still = { dx: 0, dy: 0, vx: 0, vy: 0 };
  assert.equal(thrown({ ...still, dy: -30 }), 'up');
  assert.equal(thrown({ ...still, dy: -10, vy: -.7 }), 'up');
  assert.equal(thrown({ ...still, dx: 100, dy: -30 }), 'right');
  assert.equal(thrown({ ...still, dx: -20, vx: -1 }), 'left');
  for (const little of [still, { ...still, dy: -10 }, { ...still, dx: 40 }, { ...still, dy: 200, vy: 3 }, { ...still, dy: 12, vy: -1 }])
    assert.equal(thrown(little), undefined);
});

test('a resolved approval loses its banner on the first snapshot without it and cannot replay', () => {
  const next = foregroundArrivals();
  const empty = { ...sampleSettings(), attention: [] };
  next(empty);
  const live = { ...empty, attention: [approval(-1)] };
  const [ref] = next(live, false, now);
  assert.ok(resolveReview(ref, live));
  assert.equal(resolveReview(ref, empty), undefined);
  assert.deepEqual(next(empty, false, now), []);
  assert.deepEqual(next(live, false, now), []);
});

test('timeout, manual dismissal and remote resolution keep an inert card until exit completes', () => {
  const first = card('first');
  assert.deepEqual(bannerFrame(undefined, first, false), { shown: first, leaving: false });
  const exit = bannerFrame(first, undefined, false);
  assert.deepEqual(exit, { shown: first, leaving: true });
  const done = finishBanner(exit.shown, first.key);
  assert.deepEqual(bannerFrame(done, undefined, false), { shown: undefined, leaving: false });
});

test('replacement waits for the old exit, coalesces bursts and ignores stale completions', () => {
  const first = card('first'), second = card('second'), last = card('last');
  const exit = bannerFrame(first, second, false);
  assert.deepEqual(exit, { shown: first, leaving: true });
  assert.deepEqual(bannerFrame(exit.shown, last, false), exit);
  const done = finishBanner(exit.shown, first.key);
  assert.deepEqual(bannerFrame(done, last, false), { shown: last, leaving: false });
  assert.equal(finishBanner(last, first.key), last);
});

test('reduced motion dismisses or replaces immediately, and another request joins in place', () => {
  const one = card('first'), more = card('first', { count: 2 }), next = card('second');
  assert.deepEqual(bannerFrame(one, more, false), { shown: more, leaving: false });
  assert.deepEqual(bannerFrame(one, next, true), { shown: next, leaving: false });
  assert.deepEqual(bannerFrame(one, undefined, true), { shown: undefined, leaving: false });
});

test('banner scope requires the current authenticated foreground owner, including test accounts', () => {
  const data = sampleSettings();
  const owner = { status: 'signedIn', userId: data.user.id, automatic: true };
  assert.equal(bannerScope(owner, data, false, true), data);
  for (const status of ['restoring', 'locked', 'signedOut', 'signingOut', 'offline', 'preview'])
    assert.equal(bannerScope({ ...owner, status }, data, false, true), undefined);
  assert.equal(bannerScope({ ...owner, userId: 'different' }, data, false, true), undefined);
  assert.equal(bannerScope({ ...owner, userId: null }, data, false, true), undefined);
  assert.equal(bannerScope(owner, data, true, true), undefined);
  assert.equal(bannerScope(owner, data, false, false), undefined);
  assert.equal(bannerScope(owner, undefined, false, true), undefined);
  assert.equal(bannerScope(owner, { ...data, canWrite: false }, false, true), undefined);
});

test('a request opens only within its scope, with permission, in time and as the exact draft', () => {
  const row = approval(-2);
  const data = { ...sampleSettings(), attention: [row] };
  const intent = { ref: reviewRef(data, row), mailboxId: row.mailboxId, expires: now + 60000 };
  const { id, revision, mailboxId, createdAt } = row;
  assert.deepEqual(bannerTarget(data, intent, now), { id, revision, mailboxId, createdAt });
  assert.equal(bannerTarget(data, intent, intent.expires), undefined);
  assert.equal(bannerTarget(undefined, intent, now), undefined);
  for (const change of [{ workspaceId: 'other' }, { user: { ...data.user, id: 'other' } }, { attention: [] }, { canWrite: false }])
    assert.equal(bannerTarget({ ...data, ...change }, intent, now), undefined);
  for (const change of [{ canDecide: false }, { revision: 2 }, { mailboxId: 'other' }, { createdAt: 'other' }, { draft: undefined }])
    assert.equal(bannerTarget({ ...data, attention: [{ ...row, ...change }] }, intent, now), undefined);
});

test('scope keys do not collide and future or invalid requests are silent', () => {
  const snapshot = { ...sampleSettings(), workspaceId: 'b/c' };
  snapshot.user.id = 'a';
  const next = foregroundArrivals();
  next(snapshot);
  assert.deepEqual(next({ ...snapshot, workspaceId: 'c', user: { ...snapshot.user, id: 'a/b' }, attention: [approval(0)] }, false, now), []);
  next(snapshot);
  assert.deepEqual(next({ ...snapshot, attention: [approval(600), { ...approval(-3), createdAt: 'invalid' }] }, false, now), []);
});

test('only the top native host displays a banner, for as long as the phone recommends', () => {
  const review = { id: Symbol(), modal: false };
  const editor = { id: Symbol(), modal: true };
  const attachment = { id: Symbol(), modal: true };
  assert.equal(topBannerLayer([]), undefined);
  assert.equal(topBannerLayer([review]), review);
  assert.equal(topBannerLayer([review, editor, attachment]), attachment);
  assert.equal(topBannerLayer([editor, review]), editor);
  assert.equal(remainingBannerTime(0, 100), 6500);
  assert.equal(remainingBannerTime(0, 15000), 15000);
  assert.equal(remainingBannerTime(0, 999999), 60000);
  assert.equal(remainingBannerTime(0, NaN), 6500);
});

test('a request put back up on this phone has no banner, one renewed by someone else does', () => {
  const data = sampleSettings();
  const expired = { id: 'old', mailboxId: 'personal', kind: 'approval' as const, status: 'expired' as const, createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-12T09:00:00Z', version: 'v1', subject: 'Review', recipients: ['to@example.org'], renewedAs: 'a' };
  for (const [renewed, rings] of [[['old'], []], [['other'], ['a']]] as const) {
    const next = foregroundArrivals(new Set(renewed));
    next({ ...data, attention: [] }, false, now);
    assert.deepEqual(next({ ...data, attention: [approval(-1)], activity: [expired] }, false, now).map(({ id }) => id), rings);
  }
});
