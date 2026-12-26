import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalOpening, type OpeningState } from '../src/notifications/opening.ts';
import { scopedReview, type ReviewPreview } from '../src/notifications/scopedReview.ts';
import type { Access } from '../src/auth/Account.ts';
import type { AppData } from '../src/settings/contract.ts';

const id = (n: number) => '00000000-0000-4000-8000-00000000000' + n;
const ref = { userId: id(1), workspaceId: id(2), id: id(3), createdAt: '2026-12-18T12:00:00Z', revision: '3' };
const to = ['test@example.invalid'];
const data: AppData = {
  user: { id: ref.userId, email: 'owner@example.invalid' }, workspaceId: ref.workspaceId,
  mailboxes: [{ id: id(4), email: 'mailbox@example.invalid', provider: 'imap', status: 'active', canEdit: true,
    policy: 'dashboard', notifications: { enabled: true, quietStart: null, quietEnd: null, quietTimezone: null, payloadMode: 'private' } }],
  attention: [{ id: ref.id, createdAt: ref.createdAt, revision: 3, mailboxId: id(4), kind: 'approval', canDecide: true,
    subject: 'Synthetic draft', recipients: to, draft: { to, cc: [], bcc: [], subject: 'Synthetic draft', body: 'Test only', sendAt: null } }],
  activity: [], noDelivery: true, canWrite: true, chatEnabled: true,
};
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const reply = (value: unknown): Access['request'] => async <T>() => value as T;
const read = (value: unknown) => scopedReview(reply(value), ref.userId, ref.workspaceId, ref, new AbortController().signal);

test('POST uses only the five opaque identifiers and projects no account state or action', async () => {
  const session = new AbortController();
  const preview = await scopedReview(async <T>(path: string, options?: unknown) => {
    assert.equal(path, '/settings/review');
    assert.deepEqual(options, { method: 'POST', signal: session.signal, body: ref });
    return data as T;
  }, ref.userId, undefined, { ...ref, localChoice: 'REJECT' }, session.signal);
  assert.deepEqual(Object.keys(preview!).sort(), ['assistant', 'createdAt', 'draft', 'editable', 'expiresAt', 'files', 'formatted', 'forward', 'mailboxId', 'noDelivery', 'noEdit', 'senderWarning']);
  assert.equal(preview?.senderWarning, undefined);
  assert.equal(preview?.editable, true);
  assert.equal(preview?.noDelivery, true);
  assert.equal(preview?.draft.summary, 'Test only');
  assert.equal(preview?.draft.mailbox, data.mailboxes[0].email);
});

test('preview labels follow the verified draft even with editing disabled or a scheduled send', async () => {
  const row = data.attention[0];
  const sendAt = '2027-01-01T12:00:00Z';
  const preview = await read({ ...data, noDelivery: false,
    attention: [{ ...row, draft: { ...row.draft, editable: false, sendAt } }] });
  assert.equal(preview?.editable, false);
  assert.equal(preview?.noDelivery, false);
  assert.ok(preview?.draft.scheduled);
});

test('who asks and how long it waits are there from the start, so the heading does not change when the review opens', async () => {
  const expiresAt = '2027-01-01T12:00:00Z';
  const preview = await read({ ...data, attention: [{ ...data.attention[0], assistant: 'Claude', expiresAt }] });
  assert.deepEqual([preview?.assistant, preview?.expiresAt], ['Claude', expiresAt]);
  // An older server says neither.
  const older = await read(data);
  assert.deepEqual([older?.assistant, older?.expiresAt], [undefined, undefined]);
});

test('a review opened from a notification carries the sender warning', async () => {
  const preview = await read({ ...data, attention: [{ ...data.attention[0], senderWarning: 'sender_failed' }] });
  assert.equal(preview?.senderWarning, 'sender_failed');
});

test('the files are listed with their sizes, and nothing in the preview can fetch them', async () => {
  const preview = await read({ ...data, attention: [{ ...data.attention[0], files: [{ name: 'Plan.pdf', bytes: 2048 }] }] });
  assert.deepEqual(preview?.files?.map(({ name, bytes, load, uri }) => [name, bytes, load, uri]), [['Plan.pdf', 2048, undefined, undefined]]);
  // An older server: the names in the draft are what there is.
  assert.equal((await read(data))?.files, undefined);
});

test('a forward keeps room for its original email before the review opens', async () => {
  assert.equal((await read({ ...data, attention: [{ ...data.attention[0], forward: true }] }))?.forward, true);
  assert.equal((await read(data))?.forward, undefined);
});

test('what the review adds to the draft has its place before the review opens', async () => {
  const [row] = data.attention;
  const preview = (more: object, noDelivery = false) => read({ ...data, noDelivery, attention: [{ ...row, draft: { ...row.draft, editable: false }, ...more }] });
  const known = await preview({ noEdit: 'formatting', formatted: true });
  assert.deepEqual([known?.noEdit, known?.formatted], [true, true]);
  // A reason this app has no words for, and an older server.
  for (const more of [{ noEdit: 'something_new' }, {}]) {
    const other = await preview(more);
    assert.deepEqual([other?.noEdit, other?.formatted], [false, false]);
  }
  // Test requests have only their text.
  assert.equal((await preview({ formatted: true }, true))?.formatted, false);
});

test('invalid or foreign alerts never initiate the scoped request', async () => {
  for (const input of [{ userId: id(5) }, { workspaceId: id(5) }, { id: 'bad' }, { revision: 3 }, { revision: '-1' },
    { createdAt: 'invalid' }, { localChoice: 'DELETE' }, { subject: 'unexpected' }]) {
    assert.equal(await scopedReview(async () => assert.fail('unexpected request'), ref.userId, ref.workspaceId,
      { ...ref, ...input }, new AbortController().signal), undefined);
  }
});

test('extra rows, missing draft, wrong account, stale revision and malformed responses fall back to the full read', async () => {
  const item = data.attention[0];
  for (const patch of [{ activity: undefined }, { activity: [{}] }, { workspaceId: id(8) },
    { user: { ...data.user, id: id(7) } }, { mailboxes: [...data.mailboxes, { ...data.mailboxes[0], id: id(7) }] },
    { attention: [item, { ...item, id: id(8) }] }, { attention: [] }, { attention: [{ ...item, draft: undefined }] },
    { attention: [{ ...item, revision: 4 }] }, { attention: [{ ...item, createdAt: '2026-11-11T10:00:00Z' }] }]) {
    assert.equal(await read({ ...data, ...patch }), undefined);
  }
});

function run(load: () => Promise<ReviewPreview | undefined>, allow = true) {
  const session = new AbortController();
  const displayed: { state: OpeningState; preview?: ReviewPreview }[] = [];
  const routed: number[] = [];
  const opening = approvalOpening(async () => ref, (state, preview) => displayed.push({ state, preview }),
    (_target, _signal, ticket) => routed.push(ticket), () => {}, load);
  opening.begin(session.signal, true, ref.workspaceId, allow);
  return { session, opening, routed, displayed, current: () => displayed.at(-1) };
}

test('a scoped result is read-only until the full response wins and the protected destination is mounted', async () => {
  const { session, opening, routed, current } = run(() => read(data));
  await settle();
  assert.equal(current()?.preview?.draft.title, 'Synthetic draft');
  assert.deepEqual(routed, []);
  await opening.resolve(data, session.signal);
  assert.deepEqual(routed, [1]);
  opening.shown(1);
  assert.equal(current()?.state, 'idle');
  assert.equal(current()?.preview, undefined);
});

test('preview failures never suppress normal routing and in-flight writes skip the preview', async () => {
  for (const allow of [true, false]) {
    let calls = 0;
    const { session, opening, routed, current } = run(async () => { calls++; throw Error('Unavailable'); }, allow);
    await settle();
    assert.equal(calls, allow ? 1 : 0);
    assert.equal(current()?.preview, undefined);
    await opening.resolve(data, session.signal);
    assert.deepEqual(routed, [1]);
    opening.shown(1);
  }
});

test('late results cannot reappear after dismissal, logout, timeout, stale data or faster full read', async () => {
  const preview = await read(data);
  for (const reason of ['close', 'session', 'failure', 'stale', 'full']) {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const { session, opening, displayed, routed } = run(async () => { await wait; return preview; });
    await settle();
    if (reason === 'session') session.abort();
    if (reason === 'close') opening.clear();
    if (reason === 'failure') opening.fail();
    if (reason === 'stale') await opening.resolve({ ...data, attention: [] }, session.signal);
    if (reason === 'full') await opening.resolve(data, session.signal);
    release();
    await settle();
    assert.equal(displayed.some(frame => !!frame.preview), false);
    assert.deepEqual(routed, reason === 'full' ? [1] : []);
    opening.clear();
  }
});

test('the full read can revoke preview access before any decision UI is mounted', async () => {
  const { session, opening, current, routed } = run(() => read(data));
  await settle();
  assert.ok(current()?.preview);
  await opening.resolve({ ...data, attention: [{ ...data.attention[0], draft: undefined }] }, session.signal);
  assert.deepEqual(current(), { state: 'changed', preview: undefined });
  assert.deepEqual(routed, []);
});

test('a request that is edited while its preview is up is opened again as it is now, and says so', async () => {
  const targets: unknown[] = [];
  const session = new AbortController();
  const opening = approvalOpening(async () => ref, () => {}, target => targets.push(target), () => {}, () => read(data));
  opening.begin(session.signal, true, ref.workspaceId);
  await settle();
  await opening.resolve({ ...data, attention: [{ ...data.attention[0], revision: 9 }] }, session.signal);
  const { id, mailboxId, createdAt } = data.attention[0];
  assert.deepEqual(targets, [{ id, mailboxId, createdAt, revision: 9, changed: true }]);
});

test('a warm native announcement covers the prior screen without a private read until foreground', async () => {
  let takes = 0;
  const states: OpeningState[] = [];
  const opening = approvalOpening(async () => { takes++; return ref; }, state => states.push(state),
    () => assert.fail('not authorized'), () => {});
  opening.announce();
  assert.deepEqual(states, ['opening']);
  assert.equal(takes, 0);
  const session = new AbortController();
  opening.begin(session.signal, true);
  await settle();
  assert.equal(takes, 1);
  assert.equal(states.every(value => value === 'opening'), true);
  session.abort();
  assert.equal(states.at(-1), 'idle');
});

test('preview requires explicit decision and workspace permissions throughout the handoff', async () => {
  for (const snapshot of [{ ...data, canWrite: false },
    ...[false, undefined].map(canDecide => ({ ...data, attention: [{ ...data.attention[0], canDecide }] }))]) {
    assert.equal(await read(snapshot), undefined);
    const { session, opening, current, routed } = run(() => read(data));
    await settle();
    assert.ok(current()?.preview);
    await opening.resolve(snapshot, session.signal);
    assert.deepEqual(current(), { state: 'changed', preview: undefined });
    assert.deepEqual(routed, []);
  }
});
