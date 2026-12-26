import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
const read: unknown[][] = [];
let [fixture, limited, refused, operation] = [false, false, 0, 'email_forward'];
let rich: { html: string; text: string } | undefined;
const original = { status: 'ok', moved: false, from_name: 'Ann', from_email: 'ann@example.org', date: null, preview: 'Hi', attachments: [] };
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => ({ userId: 'u', workspaceId: 'w', fixture }) } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/mobile/approvals', { namedExports: { loadRevision: async () => {
  if (refused) throw new MobileError(refused);
  return { row: { id: 'stored-id', operation }, item: { draft: { body: 'Hi Maya' } }, rich };
} } });
nodeMock.module('@/lib/approvals/fetch-original', { namedExports: { fetchOriginal: async (...args: unknown[]) => { read.push(args); return original; } } });
nodeMock.module('../settings/handler', { namedExports: { readBody: (request: Request) => request.json() } });
const { POST } = await import('./route');
const { POST: look } = await import('../formatted/route');

const body = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 1, workspaceId: 'w' };
const send = (value: object = body) => POST(new Request('https://mcpemails.com/api/mobile/original', { method: 'POST', body: JSON.stringify(value) }));

test('the mailbox is read only for an exact request this person may review', async () => {
  assert.equal((await send({ ...body, extra: 1 })).status, 400);
  assert.equal((await send({ ...body, workspaceId: 'other' })).status, 409);
  fixture = true;
  assert.equal((await send()).status, 403);
  fixture = false;
  limited = true;
  assert.equal((await send()).status, 429);
  limited = false;
  // A viewer or private mailbox, and a request that was changed or handled.
  for (refused of [403, 409]) assert.equal((await send()).status, refused);
  refused = 0;
  operation = 'email_send';
  assert.equal((await send()).status, 400);
  operation = 'email_forward';
  assert.equal(read.length, 0);
});

test('the answer is never cached and carries the account the app checks', async () => {
  const response = await send();
  assert.deepEqual(await response.json(), { user: { id: 'u' }, workspaceId: 'w', original });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(read, [['stored-id', 'w']]);
});

// The same doors in front of the formatted version of any held email.
const show = (value: object = body) => look(new Request('https://mcpemails.com/api/mobile/formatted', { method: 'POST', body: JSON.stringify(value) }));

test('how an email looks is answered only for exactly the version on the screen', async () => {
  rich = { html: '<p>Hi <b>Maya</b></p>', text: 'Hi Maya' };
  assert.equal((await show({ ...body, extra: 1 })).status, 400);
  assert.equal((await show({ ...body, revision: undefined })).status, 400);
  assert.equal((await show({ ...body, workspaceId: 'other' })).status, 409);
  fixture = true;
  assert.equal((await show()).status, 403);
  fixture = false;
  limited = true;
  assert.equal((await show()).status, 429);
  limited = false;
  for (refused of [403, 409, 503]) assert.deepEqual([(await show()).status, await (await show()).json()], [refused, {}]);
  refused = 0;
});

test('the formatted version is never cached, and null when the text is all there is', async () => {
  const response = await show();
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { user: { id: 'u' }, workspaceId: 'w', formatted: {
    html: '<p>Hi <b>Maya</b></p>', links: [], colors: false, remote: 0, missing: 0, before: '', after: '' } });
  for (rich of [undefined, { html: '<p>Hi Maya</p>', text: 'Hi Maya' }, { html: '<b>Hi Sam</b>', text: 'Hi Sam' }])
    assert.equal((await (await show()).json()).formatted, null);
});
