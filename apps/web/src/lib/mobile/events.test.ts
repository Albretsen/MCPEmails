import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyMobile, watchMobile } from './events.ts';
import type { MobileContext } from './auth';

const context = {workspaceId: 'first', inboxIds: ['box']} as MobileContext;
test('an external change and a same-workspace commit invalidate the stream without data', async () => {
  const abort = new AbortController();
  let version = 'sensitive';
  const reader = watchMobile(context, abort.signal, async () => version, 5, 2000).getReader();
  const next = async () => new TextDecoder().decode((await reader.read()).value);
  assert.equal(await next(), 'data: ready\n\n');
  notifyMobile('second', 'box');
  notifyMobile('first', 'hidden');
  version = 'new row';
  assert.equal(await next(), 'data: changed\n\n');
  notifyMobile('first', 'box');
  assert.equal(await next(), 'data: changed\n\n');
  abort.abort();
  notifyMobile('first', 'box');
  assert.ok((await reader.read()).done);
});
test('failure, timeout and cancellation close watchers', async () => {
  const { signal } = new AbortController();
  const stream = watchMobile(context, signal, async () => 'a', 50, 20);
  const reader = stream.getReader();
  await reader.read();
  assert.ok((await reader.read()).done);
  const failed = watchMobile(context, signal, async () => { throw Error(); });
  assert.ok((await failed.getReader().read()).done);
  await watchMobile(context, signal, async () => 'b').cancel();
  notifyMobile('first', 'box');
});
