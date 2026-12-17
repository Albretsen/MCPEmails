/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { hosted } from '../src/auth/accountTransport.ts';
import { consumeEvents, subscribe, type Hint } from '../src/auth/events.ts';

function stream(...chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
}

test('hosted events require a verified endpoint and accept only authenticated invalidation hints', async () => {
  const origin = 'https://staging.mcpemails.com/api/mobile';
  for (const mode of ['ok', 'wrong origin', 'unmarked', 'wrong content type']) {
    const received: Hint[] = [];
    const transport: typeof fetch = async (input, init) => {
      const url = String(input);
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.credentials, 'omit');
      assert.equal(init?.cache, 'no-store');
      const auth = new Headers(init?.headers).get('authorization');
      if (url === origin + '/settings') {
        assert.equal(auth, null);
        return Object.defineProperty(Response.json({}, {
          status: 401, headers: { 'x-mcpemails-mobile': 'settings-v1' },
        }), 'url', { value: url });
      }
      assert.equal(url, origin + '/events');
      assert.equal(init?.method, 'GET');
      assert.equal(auth, 'Bearer test-token');
      const headers = new Headers({
        'content-type': mode === 'wrong content type' ? 'text/plain' : 'text/event-stream; charset=utf-8',
      });
      if (mode !== 'unmarked') headers.set('x-mcpemails-mobile', 'settings-v1');
      const response = new Response(stream('data: re', 'ady\n', '\ndata: alive\n\ndata: changed\n\n'), { headers });
      return Object.defineProperty(response, 'url', { value: mode === 'wrong origin' ? 'https://example.org/events' : url });
    };
    const request = hosted(transport, 'id', 'test-token', () => true, '/events', { onEvent: hint => received.push(hint) });
    if (mode === 'ok') await request;
    else await assert.rejects(request);
    assert.deepEqual(received, mode === 'ok' ? ['ready', 'alive', 'changed'] : []);
  }
});

test('unexpected data and oversized frames fail closed, and sign-out drops subsequent buffered events', async () => {
  for (const invalid of ['data: {"id":"123"}\n\n', 'data: approve\n\n', 'a'.repeat(4097)]) {
    const body = stream(invalid);
    await assert.rejects(consumeEvents(body, () => true, () => assert.fail('unexpected event')), /Invalid event/);
    assert.equal(body.locked, false);
  }
  const received: Hint[] = [];
  const body = stream('data: ready\n\ndata: changed\n\n', 'data: alive\n\n');
  await consumeEvents(body, () => !received.length, event => received.push(event));
  assert.deepEqual(received, ['ready']);
  assert.equal(body.locked, false);
});

test('ready reconciles missed data, heartbeats extend the timeout and reconnect stops on unsubscribe', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sessions: { signal: AbortSignal; event: (hint: Hint) => void }[] = [];
  let online = false;
  let refreshes = 0;
  const stop = subscribe((signal, event) => new Promise<void>(resolve => {
    sessions.push({ signal, event });
    signal.addEventListener('abort', () => resolve(), { once: true });
  }), () => refreshes++, value => { online = value; });
  const first = sessions[0];
  first.event('ready');
  assert.equal(online, true);
  assert.equal(refreshes, 1);
  t.mock.timers.tick(15000);
  first.event('alive');
  t.mock.timers.tick(15000);
  assert.equal(first.signal.aborted, false);
  assert.equal(refreshes, 1);
  first.event('changed');
  assert.equal(refreshes, 2);
  t.mock.timers.tick(16000);
  await Promise.resolve();
  assert.equal(first.signal.aborted, true);
  assert.equal(online, false);
  t.mock.timers.tick(799);
  assert.equal(sessions.length, 1);
  t.mock.timers.tick(1);
  assert.equal(sessions.length, 2);
  sessions[1].event('ready');
  assert.equal(refreshes, 3);
  stop();
  assert.equal(sessions[1].signal.aborted, true);
  sessions[1].event('changed');
  await Promise.resolve();
  t.mock.timers.tick(60000);
  assert.equal(sessions.length, 2);
  assert.equal(refreshes, 3);
});
