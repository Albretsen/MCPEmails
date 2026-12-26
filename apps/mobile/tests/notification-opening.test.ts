import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalOpening, type OpeningState } from '../src/notifications/opening.ts';
import type { AppData } from '../src/settings/contract.ts';

const item = { id: 'draft', revision: 1, createdAt: '2026-12-16T08:00:00Z', mailboxId: 'b' };
const data: AppData = {
  user: { id: 'u', email: 'user@example.com' }, workspaceId: 'w', mailboxes: [],
  canWrite: true, chatEnabled: false,
  attention: [{ ...item, kind: 'approval', subject: 'Private subject', recipients: ['user@example.com'] }],
};
const ref = { userId: 'u', workspaceId: 'w', id: item.id, revision: '1', createdAt: item.createdAt };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function example(take: () => Promise<unknown> = async () => ref) {
  const session = new AbortController();
  const states: OpeningState[] = [];
  const routes: { target: unknown; ticket: number }[] = [];
  const opening = approvalOpening(take, value => states.push(value),
    (target, _signal, ticket) => routes.push({ target, ticket }), () => {});
  return { opening, routes, session, signal: session.signal, state: () => states.at(-1), states };
}

test('cold lookup shows neutral progress before the network and holds until the exact request lays out', async () => {
  const { opening, signal, routes, state } = example();
  opening.begin(signal, false);
  await settle();
  assert.equal(state(), 'opening');
  assert.equal(routes.length, 0);
  await opening.resolve(data, signal);
  assert.deepEqual(routes, [{ target: item, ticket: 1 }]);
  opening.shown(2);
  assert.equal(state(), 'opening');
  opening.shown(1);
  assert.equal(state(), 'idle');
});

test('ordinary resume and missing native bridge do not show progress or wait for a network read', async () => {
  for (const take of [async () => null, async () => { throw Error('Unavailable'); }]) {
    const { opening, signal, states, state } = example(take);
    opening.begin(signal, false);
    await settle();
    assert.equal(states.includes('opening'), false);
    assert.equal(state(), 'idle');
  }
});

test('an announced tap signals immediately but cannot reuse stale, cross-account or cross-workspace data', async () => {
  for (const snapshot of [{ ...data, attention: [] }, { ...data, workspaceId: 'different' },
    { ...data, user: { ...data.user, id: 'different' } }]) {
    const { opening, routes, signal, state } = example();
    opening.begin(signal, true);
    assert.equal(state(), 'opening');
    await opening.resolve(snapshot, signal);
    assert.equal(routes.length, 0);
    assert.equal(state(), 'changed');
  }
});

test('a request that was edited or answered since still opens, without the choice', async () => {
  const entry = { id: item.id, mailboxId: item.mailboxId, createdAt: item.createdAt, updatedAt: item.createdAt, kind: 'approval', status: 'rejected',
    version: '2', subject: 'Private subject', recipients: [] } as const;
  for (const [snapshot, target] of [
    [{ ...data, attention: [{ ...data.attention[0], revision: 2 }] }, { ...item, revision: 2, changed: true }],
    [{ ...data, attention: [], activity: [entry] }, item],
  ] as [AppData, object][]) {
    const { opening, routes, signal, state } = example(async () => ({ ...ref, localChoice: 'APPROVE' }));
    opening.begin(signal, true);
    await opening.resolve(snapshot, signal);
    assert.deepEqual(routes, [{ target, ticket: 1 }]);
    opening.shown(1);
    assert.equal(state(), 'idle');
  }
});

test('reviewReady after a resume probe drains a one-shot tap routes once against the newer read', async () => {
  const references = [ref, null];
  const { opening, signal, routes } = example(async () => references.shift());
  opening.begin(signal, false);
  const old = opening.resolve(data, signal);
  opening.begin(signal, true);
  await Promise.all([old, opening.resolve(data, signal), opening.resolve(data, signal)]);
  assert.deepEqual(routes, [{ target: item, ticket: 2 }]);
  opening.shown(2);
});

test('session abort, background or read failure clears a delayed tap permanently', async () => {
  for (const abort of [true, false]) {
    const { opening, routes, signal, session, state } = example();
    opening.begin(signal, true);
    const pending = opening.resolve(data, signal);
    if (abort) session.abort();
    else opening.clear();
    await pending;
    await opening.resolve(data, signal);
    assert.equal(routes.length, 0);
    assert.equal(state(), 'idle');
  }
});

test('a stalled lookup or navigation cannot hold the cover indefinitely', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { opening, signal, state, routes } = example();
  opening.begin(signal, true);
  t.mock.timers.tick(12000);
  await opening.resolve(data, signal);
  assert.equal(state(), 'failed');
  assert.equal(routes.length, 0);
});

test('a delayed native event while waiting for navigation keeps the tap until the matching layout', async () => {
  const references = [ref, null];
  const { opening, signal, routes, state } = example(async () => references.shift());
  opening.begin(signal, false);
  await opening.resolve(data, signal);
  opening.begin(signal, true);
  opening.shown(1);
  await opening.resolve(data, signal);
  assert.deepEqual(routes.at(-1), { target: item, ticket: 2 });
  assert.equal(state(), 'opening');
  opening.shown(2);
  assert.equal(state(), 'idle');
});
