import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Record<string, unknown> }) => void };
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
let [fixture, limited, refused, status] = [false, false, 0, 'same'];
const checked: unknown[] = [];
const notified: unknown[][] = [];
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => ({ userId: 'u', workspaceId: 'w', fixture }) } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true } });
nodeMock.module('@/lib/mobile/events', { namedExports: { notifyMobile: (...args: unknown[]) => { notified.push(args); } } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/mobile/approvals', { namedExports: { checkHeld: async (_ctx: unknown, body: unknown) => {
  if (refused) throw new MobileError(refused);
  checked.push(body);
  return status;
} } });
nodeMock.module('../settings/handler', { namedExports: { readBody: (request: Request) => request.json() } });
const { POST } = await import('./route');

const body = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 1, workspaceId: 'w' };
const send = (value: object = body) => POST(new Request('https://mcpemails.com/api/mobile/held', { method: 'POST', body: JSON.stringify(value) }));

test('only an exact request in this workspace is checked', async () => {
  assert.equal((await send({ ...body, extra: 1 })).status, 400);
  assert.equal((await send({ ...body, workspaceId: 'other' })).status, 409);
  fixture = true;
  assert.equal((await send()).status, 403);
  fixture = false;
  limited = true;
  assert.equal((await send()).status, 429);
  limited = false;
  for (refused of [403, 409, 503]) assert.equal((await send()).status, refused);
  refused = 0;
  assert.equal(checked.length, 0);
});

test('a new version is announced to other screens, anything else is only answered', async () => {
  for (status of ['same', 'gone', 'blocked', 'changed']) {
    const response = await send();
    assert.deepEqual(await response.json(), { user: { id: 'u' }, workspaceId: 'w', status });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  assert.deepEqual(notified, [['w', 'b']]);
});
