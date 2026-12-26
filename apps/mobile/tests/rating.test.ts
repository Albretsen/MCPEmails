import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { blank, blocked, countApproval, countAsk, decode, healthy, limits, ours, supportQuiet, testLimits,
  type Block, type History, type Moment } from '../src/rating/policy.ts';
import { createRating } from '../src/rating/session.ts';

const day = 86_400_000;
const start = new Date(2027, 0, 10, 12).getTime();
const ready: History = { days: 3, lastDay: '2027-1-10', approvals: 5, asked: [] };
const good: Moment = { customer: true, cleared: true, trouble: false, healthy: true, free: true, relocks: false, version: '0.2.0' };

test('every rule blocks on its own and nothing else does', () => {
  const table: [Block | undefined, Partial<History>, Partial<Moment>][] = [
    [undefined, {}, {}],
    ['account', {}, { customer: false }],
    ['moment', {}, { cleared: false }],
    ['trouble', {}, { trouble: true }],
    ['health', {}, { healthy: false }],
    ['covered', {}, { free: false }],
    ['lock', {}, { relocks: true }],
    ['days', { days: 2 }, {}],
    ['approvals', { approvals: 4 }, {}],
    ['support', { support: start }, {}],
    ['support', { support: start - supportQuiet + 1 }, {}],
    [undefined, { support: start - supportQuiet }, {}],
    ['version', { version: '0.2.0' }, {}],
    ['version', {}, { version: undefined }],
    [undefined, { version: '0.1.0' }, {}],
    ['cooldown', { asked: [start - limits.gap + 1] }, {}],
    ['cooldown', { asked: [start + day] }, {}],
    [undefined, { asked: [start - limits.gap] }, {}],
    ['year', { asked: [start - 300 * day, start - 130 * day] }, {}],
    [undefined, { asked: [start - 365 * day, start - 130 * day] }, {}],
  ];
  for (const [expected, history, moment] of table) {
    assert.equal(blocked({ ...ready, ...history }, { ...good, ...moment }, start), expected, JSON.stringify([history, moment]));
  }
});

test('the development switch only relaxes waiting, never the screen or trouble rules', () => {
  const used = { ...blank(), days: 1, approvals: 1, asked: [start - 1], version: '0.2.0' };
  assert.equal(blocked(used, good, start, testLimits), undefined);
  for (const bad of [{ cleared: false }, { trouble: true }, { healthy: false }, { free: false }])
    assert.ok(blocked(used, { ...good, ...bad }, start, testLimits));
});

test('days count once each and a damaged record starts over', () => {
  let history = blank();
  for (const today of ['2027-1-8', '2027-1-8', '2027-1-10']) history = countApproval(history, today);
  assert.deepEqual([history.days, history.approvals], [2, 3]);
  assert.deepEqual(decode(JSON.stringify(history)), history);
  assert.deepEqual(countAsk({ ...ready, asked: [start - 400 * day] }, start, '1').asked, [start]);
  for (const bad of [null, '', '{', '[]', 'null', '{"days":-1,"approvals":1,"lastDay":"","asked":[]}'])
    assert.deepEqual(decode(bad), blank());
});

test('our own addresses, broken mailboxes and recent failures are left out', () => {
  assert.ok(ours('Review@mcpemails.com') && ours('x@mcpemails.dev'));
  assert.ok(!ours('someone@example.com') && !ours('x@mcpemails.com.example.org'));
  const box = { status: 'active' } as never;
  const failed = (updatedAt: number) => [{ status: 'failed', updatedAt: new Date(updatedAt).toISOString() }] as never;
  assert.ok(healthy({ mailboxes: [box], attention: [] }, start));
  assert.ok(healthy({ mailboxes: [box], attention: [], activity: failed(start - 2 * day) }, start));
  assert.ok(!healthy({ mailboxes: [box], attention: [], activity: failed(start - 1000) }, start));
  assert.ok(!healthy({ mailboxes: [], attention: [] }, start));
  assert.ok(!healthy({ mailboxes: [box, { status: 'error' } as never], attention: [] }, start));
  assert.ok(!healthy({ mailboxes: [box], attention: [{} as never] }, start));
});

const { cleared: _, trouble: __, ...screen } = good;
function phone(saved: History | null = ready) {
  const state = {
    time: start, value: saved && JSON.stringify(saved), requests: 0, installed: true, broken: false,
    screen: async (): Promise<typeof screen | undefined> => screen,
    history: () => decode(state.value),
  };
  const open = () => createRating({
    now: () => state.time,
    read: async () => { if (state.broken) throw Error('locked'); return state.value; },
    save: async value => { if (state.broken) throw Error('locked'); state.value = value; },
    available: async () => state.installed,
    request: async () => { state.requests++; },
  });
  return { state, open };
}

test('asks once, then restarting, another day or a new version waits out the gap', async () => {
  const { state, open } = phone();
  let rating = open();
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'asked');
  assert.equal(await rating.ask(() => state.screen()), 'moment');
  rating = open();
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'version');
  state.screen = async () => ({ ...screen, version: '0.3.0' });
  state.time += limits.gap - 1;
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'cooldown');
  state.time += 1;
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'asked');
  assert.equal(state.requests, 2);
});

test('needs a fresh approval that emptied the queue, in a visit without trouble', async () => {
  const { state, open } = phone();
  const rating = open();
  assert.equal(rating.justCleared(), false);
  rating.approved(false);
  assert.equal(rating.justCleared(), false);
  rating.approved(true);
  assert.equal(rating.justCleared(), true);
  rating.pass();
  assert.equal(await rating.ask(() => state.screen()), 'moment');
  rating.approved(true);
  state.time += 29_999;
  assert.equal(rating.justCleared(), true);
  state.time += 1;
  assert.equal(rating.justCleared(), false);
  rating.hold();
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'trouble');
  rating.reset();
  assert.equal(await rating.ask(() => state.screen()), 'moment');
  rating.approved(true);
  assert.equal(await rating.ask(() => state.screen()), 'asked');
});

test('counts from a first approval and a sent support message keeps it quiet', async () => {
  const { state, open } = phone(null);
  const rating = open();
  for (let i = 0; i < 5; i++) {
    rating.approved(true);
    assert.equal(await rating.ask(() => state.screen()), i < 4 ? 'days' : 'asked');
    if (i % 2) state.time += day;
  }
  rating.support();
  await rating.ask(() => state.screen());
  assert.equal(state.history().support, state.time);
});

test('no store, a closed screen or failed storage never asks or spends a turn', async () => {
  const { state, open } = phone();
  const rating = open();
  rating.approved(true);
  state.installed = false;
  assert.equal(await rating.ask(() => state.screen()), 'unavailable');
  state.installed = true;
  let looks = 0;
  assert.equal(await rating.ask(async () => ++looks > 2 ? undefined : screen), 'left');
  assert.deepEqual(state.history().asked, []);
  state.broken = true;
  assert.equal(await rating.ask(() => state.screen()), 'failed');
  state.broken = false;
  assert.equal(state.requests, 0);
  assert.equal(await rating.ask(() => state.screen()), 'asked');
});

test('one caller asks, and only a development build can use the switch', () => {
  assert.match(readFileSync('src/rating/rating.ts', 'utf8'), /testing = __DEV__ && process\.env\.EXPO_PUBLIC_RATING_TEST/);
  // A config URL would make Expo open the store page instead of the popup.
  assert.doesNotMatch(readFileSync('app.json', 'utf8'), /StoreUrl/);
});
