// /api/mobile/support through the exported handler. Stubbed: mobile sign-in,
// an in-memory support_tickets table and Resend. The web ticket flow
// (validation, rate limits, storage, email) runs for real.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

process.env.CSRF_SECRET = 'ab'.repeat(32);
process.env.RESEND_API_KEY = 're_test_dummy';
const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports: Record<string, unknown> }) => void;
};

class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
type Row = Record<string, unknown> & { id: string; ref: string; created_at: string };
const rows: Row[] = [];
const sends: Array<Record<string, unknown>> = [];
let failInsert = false;
let hold: Promise<void> | undefined;
let fixture = false;
let userId = 'person';

const db = { from(table: string) {
  assert.equal(table, 'support_tickets');
  const filters: Array<(row: Row) => boolean> = [];
  let insert: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  const found = () => rows.filter(row => filters.every(match => match(row)));
  const query = {
    select() { return query; },
    insert(row: Record<string, unknown>) { insert = row; return query; },
    update(row: Record<string, unknown>) { update = row; return query; },
    eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query; },
    gte(key: string, value: string) { filters.push(row => String(row[key]) >= value); return query; },
    async maybeSingle() { return { data: found()[0] ?? null, error: null }; },
    async single() {
      await hold;
      if (failInsert) return { data: null, error: { code: '08006' } };
      if (rows.some(row => row.id === insert?.id)) return { data: null, error: { code: '23505' } };
      const row = { created_at: new Date().toISOString(), ref: 'MCPE-' + (1001 + rows.length), ...insert } as Row;
      rows.push(row);
      return { data: row, error: null };
    },
    then(resolve: (value: unknown) => void) {
      if (update) for (const row of found()) Object.assign(row, update);
      resolve({ count: found().length, data: null, error: null });
    },
  };
  return query;
} };

nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async (request: Request) => {
  if (!request.headers.has('authorization')) throw new MobileError(401);
  return { db, userId, workspaceId: 'account', role: 'owner', fixture, email: 'person@example.com', inboxIds: [] };
} } });
for (const [name, key] of [['activity', 'changeActivity'], ['approvals', 'changeApproval'], ['attachments', 'readAttachment'],
  ['settings', 'changeSetting'], ['events', 'notifyMobile']]) {
  nodeMock.module('@/lib/mobile/' + name, { namedExports: { [key]: () => {}, activityTarget: () => {}, decideBatch: () => {}, loadRevision: () => {} } });
}
nodeMock.module('@/lib/mobile/snapshot', { namedExports: { snapshot: () => {}, reviewSnapshot: () => {} } });
nodeMock.module('resend', { namedExports: { Resend: class {
  emails = { send: async (payload: Record<string, unknown>) => { sends.push(payload); return { data: { id: 'x' }, error: null }; } };
} } });

const { POST } = await import('./route.ts');
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const message = (change: Record<string, unknown> = {}) => ({
  id: id(1), topic: 'bug', message: 'The list is empty\nIt worked yesterday.',
  app: { version: '0.2.0 (12)', platform: 'ios', os: '27.2' }, ...change,
});
const post = (body: unknown, headers: Record<string, string> = { authorization: 'Bearer test' }) =>
  POST(new Request('https://example.invalid/api/mobile/support', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

test.beforeEach(() => {
  rows.length = 0;
  sends.length = 0;
  failInsert = false;
  fixture = false;
  hold = undefined;
  userId = 'person';
});

test('no session stores and sends nothing', async () => {
  assert.equal((await post(message(), {})).status, 401);
  assert.deepEqual([rows.length, sends.length], [0, 0]);
});

test('files a ticket for the session address with only the app details attached', async () => {
  const response = await post(message({
    email: 'someone.else@example.com', token: 'PRIVATE', app: { ...message().app, mailbox: 'PRIVATE' },
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual(await response.json(), { user: { id: 'person' }, workspaceId: 'account', reference: 'MCPE-1001' });
  const [row] = rows;
  assert.equal(row.email, 'person@example.com');
  assert.equal(row.user_id, 'person');
  assert.equal(row.category, 'bug');
  assert.equal(row.subject, 'The list is empty');
  assert.equal(row.source, 'form_signed_in');
  assert.deepEqual(row.context, {
    workspace_id: null, plan: null, mailboxes: [], from: 'mobile-app', provider: null, code: null,
    app: { version: '0.2.0 (12)', platform: 'ios', os: '27.2' },
  });
  assert.equal(sends.length, 1);
  assert.equal(sends[0].replyTo, 'person@example.com');
  assert.match(String(sends[0].text), /App: 0\.2\.0 \(12\) \| ios 27\.2/);
  assert.doesNotMatch(JSON.stringify([rows, sends]), /PRIVATE|someone\.else/);
});

test('malformed app details are dropped without losing the message', async () => {
  for (const [n, app] of [undefined, 'ios', { version: '<b>', platform: 'windows', os: 'x'.repeat(99) }].entries()) {
    assert.equal((await post(message({ id: id(n + 1), app }))).status, 200);
    assert.deepEqual((rows[n].context as { app: unknown }).app, { version: null, platform: null, os: null });
  }
});

test('invalid messages are refused with the web form’s codes', async () => {
  for (const [change, error] of [
    [{ topic: 'sales' }, 'invalid_category'], [{ topic: undefined }, 'invalid_category'],
    [{ message: ' \n ' }, 'message_required'], [{ message: 7 }, 'message_required'],
    [{ message: 'x'.repeat(5001) }, 'message_too_long'],
  ] as const) {
    const response = await post(message(change));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
  }
  for (const body of ['{', 'null', JSON.stringify(message({ id: 'one' }))]) assert.equal((await post(body)).status, 400);
  assert.equal((await post(message({ message: 'x'.repeat(70_000) }))).status, 413);
  assert.deepEqual([rows.length, sends.length], [0, 0]);
});

test('a long first line becomes a short subject and the full text is kept', async () => {
  const text = '📮'.repeat(400);
  assert.equal((await post(message({ message: text }))).status, 200);
  assert.equal(rows[0].subject, '📮'.repeat(49) + '…');
  assert.equal(rows[0].message, text);
});

test('the web form’s hourly limit applies, and a retry of a filed message still gets its reference', async () => {
  for (const n of [1, 2, 3]) assert.equal((await post(message({ id: id(n) }))).status, 200);
  const limited = await post(message({ id: id(4) }));
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'rate_limited' });
  const again = await post(message({ id: id(2) }));
  assert.equal(again.status, 200);
  assert.equal((await again.json()).reference, 'MCPE-1002');
  assert.deepEqual([rows.length, sends.length], [3, 3]);
});

test('two copies sent at the same moment file one ticket and send one email', async () => {
  const release = Promise.withResolvers<void>();
  hold = release.promise;
  const copies = [post(message()), post(message())];
  await new Promise(resolve => setTimeout(resolve, 20));
  release.resolve();
  const replies = await Promise.all((await Promise.all(copies)).map(response => response.json()));
  assert.deepEqual(replies.map(reply => reply.reference), ['MCPE-1001', 'MCPE-1001']);
  assert.deepEqual([rows.length, sends.length], [1, 1]);
});

test('the same message id from another account is a separate ticket', async () => {
  await post(message());
  userId = 'someone';
  assert.equal((await (await post(message())).json()).reference, 'MCPE-1002');
  assert.notEqual(rows[0].id, rows[1].id);
});

test('a failed write is reported as unavailable and nothing is sent', async () => {
  failInsert = true;
  assert.equal((await post(message())).status, 503);
  assert.equal(sends.length, 0);
});

test('the isolated test account sees the whole flow but files and sends nothing', async () => {
  fixture = true;
  assert.equal((await post(message({ topic: 'sales' }))).status, 400);
  const response = await post(message());
  assert.equal((await response.json()).reference, 'MCPE-TEST');
  assert.deepEqual([rows.length, sends.length], [0, 0]);
});
