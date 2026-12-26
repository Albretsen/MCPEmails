import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
const read: Record<string, unknown>[] = [];
let [fixture, limited, refused, operation] = [false, false, 0, 'email_forward'];
let answer = () => Response.json({ status: 'ok', moved: false, from: { name: 'Ann', email: 'ann@example.org' }, date: null, preview: 'Hi',
  attachments: [{ filename: 'invoice\u202Efdp.exe', size_bytes: 4 }] });
const original = { status: 'ok', moved: false, from_name: 'Ann', from_email: 'ann@example.org', date: null, preview: 'Hi',
  attachments: [{ filename: 'invoicefdp.exe', size_bytes: 4 }] };
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => ({ userId: 'u', workspaceId: 'w', fixture }) } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/mobile/approvals', { namedExports: { loadRevision: async () => {
  if (refused) throw new MobileError(refused);
  return { row: { id: 'stored-id', operation } };
} } });
nodeMock.module('@/lib/deploy/mail-edge', { namedExports: {
  mailEdgeHeaders: (key: string) => ({ Authorization: 'Bearer ' + key }),
  mailEdgeFetch: async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://db.example/functions/v1/mcp-server/approval-original');
    assert.deepEqual([options.headers, options.redirect], [{ Authorization: 'Bearer service' }, 'error']);
    read.push(JSON.parse(String(options.body)));
    return answer();
  },
} });
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.example';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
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
  assert.deepEqual(read, [{ approval_id: 'stored-id', workspace_id: 'w' }]);
});

test('one of its files, or of a saved draft that waits, comes through as it is', async () => {
  const file = { position: 0, name: 'invoicefdp.exe' };
  const bytes = Buffer.from([0, 255, 128, 10]);
  for (operation of ['email_forward', 'draft_send']) {
    read.length = 0;
    answer = () => new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '4' } });
    const response = await send({ ...body, file });
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    assert.deepEqual(['content-type', 'content-length', 'cache-control', 'x-mcpemails-mobile', 'x-content-type-options', 'content-disposition'].map(name => response.headers.get(name)),
      ['application/octet-stream', '4', 'private, no-store', 'settings-v1', 'nosniff', 'attachment']);
    assert.deepEqual(read, [{ approval_id: 'stored-id', workspace_id: 'w', file }]);
  }
  for (const [reply, status] of [[() => Response.json({ status: 'unavailable', reason: 'too_large' }), 'too_large'],
    [() => Response.json({ status: 'unavailable', reason: 'changed' }), 'changed'], [() => Response.json({}, { status: 500 }), 'mailbox'],
    // An older mail service does not know the question and answers the other one.
    [() => Response.json({ status: 'ok' }), 'mailbox'], [() => { throw new TypeError('reset'); }, 'mailbox']] as const) {
    answer = reply;
    const response = await send({ ...body, file });
    assert.deepEqual([response.status, await response.json()], [200, { user: { id: 'u' }, workspaceId: 'w', status }]);
  }
});

test('a file is asked for only by its place and name, in a request that may be read', async () => {
  const file = { position: 0, name: 'a.pdf' };
  read.length = 0;
  for (const wrong of [null, 'a.pdf', {}, { position: 0 }, { ...file, position: -1 }, { ...file, position: 1.5 }, { ...file, name: '' },
    { ...file, name: 'x'.repeat(1001) }, { ...file, path: '../a.pdf' }]) assert.equal((await send({ ...body, file: wrong })).status, 400);
  for (refused of [403, 409]) assert.equal((await send({ ...body, file })).status, refused);
  refused = 0;
  operation = 'email_send';
  assert.equal((await send({ ...body, file })).status, 400);
  // A saved draft has no original.
  operation = 'draft_send';
  assert.equal((await send()).status, 400);
  assert.equal(read.length, 0);
});
