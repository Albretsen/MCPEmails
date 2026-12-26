// PATCH /api/mobile/settings/approvals through the exported handler. The
// decisions themselves: src/lib/mobile/approvals-batch.test.ts.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports: Record<string, unknown> }) => void;
};
class MobileError extends Error {
  readonly status: number;
  constructor(status: number) { super(); this.status = status; }
}
const steps: string[] = [];
let refused: Error | undefined;
let offline = false;
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async (request: Request) => {
  if (!request.headers.has('authorization')) throw new MobileError(401);
  return { workspaceId: 'studio' };
} } });
nodeMock.module('@/lib/mobile/approvals', { namedExports: { changeApproval: () => {}, loadRevision: () => {}, decideBatch: async () => {
  if (refused) throw refused;
  steps.push('decide');
  return { results: [{ id: 'a', outcome: 'done' }, { id: 'b', outcome: 'changed' }], mailboxes: ['one'] };
} } });
nodeMock.module('@/lib/mobile/snapshot', { namedExports: { reviewSnapshot: () => {}, snapshot: async () => {
  if (offline) throw new MobileError(503);
  steps.push('snapshot');
  return { workspaceId: 'studio' };
} } });
nodeMock.module('@/lib/mobile/events', { namedExports: { notifyMobile: (_: string, mailbox: string) => steps.push('notify ' + mailbox) } });
nodeMock.module('@/lib/mobile/activity', { namedExports: { activityTarget: () => {}, changeActivity: () => {} } });
nodeMock.module('@/lib/mobile/attachments', { namedExports: { readAttachment: () => {} } });
nodeMock.module('@/lib/mobile/settings', { namedExports: { changeSetting: () => {} } });

const { PATCH } = await import('./route.ts');
const send = (headers: Record<string, string> = { authorization: 'Bearer test' }, body = '{}') =>
  PATCH(new Request('https://example.invalid/', { method: 'PATCH', headers: { 'content-type': 'application/json', ...headers }, body }));

test('one answer carries every outcome and one snapshot read after the decisions', async () => {
  const response = await send();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  assert.deepEqual(await response.json(), { workspaceId: 'studio',
    results: [{ id: 'a', outcome: 'done' }, { id: 'b', outcome: 'changed' }] });
  assert.deepEqual(steps, ['decide', 'notify one', 'snapshot']);
});

test('no session, a bad batch, an oversized body or a failed read never looks like success', async () => {
  assert.equal((await send({})).status, 401);
  assert.equal((await send(undefined, JSON.stringify('x'.repeat(16384)))).status, 413);
  refused = new MobileError(400);
  assert.equal((await send()).status, 400);
  refused = undefined;
  offline = true;
  const response = await send();
  assert.equal(response.status, 503);
  assert.ok(!('results' in await response.json()));
});
