import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
const read: unknown[][] = [];
let [fixture, limited, refused, operation] = [false, false, 0, 'email_forward'];
const original = { status: 'ok', moved: false, from_name: 'Ann', from_email: 'ann@example.org', date: null, preview: 'Hi', attachments: [] };
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => ({ userId: 'u', workspaceId: 'w', fixture }) } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/mobile/approvals', { namedExports: { loadRevision: async () => {
  if (refused) throw new MobileError(refused);
  return { row: { id: 'stored-id', operation } };
} } });
nodeMock.module('@/lib/approvals/fetch-original', { namedExports: { fetchOriginal: async (...args: unknown[]) => { read.push(args); return original; } } });
nodeMock.module('../settings/handler', { namedExports: { readBody: (request: Request) => request.json() } });
const { POST } = await import('./route');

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
