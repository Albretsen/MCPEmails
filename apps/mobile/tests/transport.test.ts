/// <reference types="node" />
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket as CustomSocket } from 'ws';
import { startFixture } from '../scripts/preview-requests.ts';
import { connectPreview } from '../src/approval/transportClient.ts';
import { decodeSnapshot, host, path, protocol, type Device } from '../src/approval/transportProtocol.ts';

async function until(condition: () => boolean) {
  for (let i = 0; i < 200 && !condition(); i++) await delay(10);
  assert.ok(condition(), 'Expected loopback event did not arrive');
}

async function fixture(t: TestContext) {
  // Ephemeral port. Tests cannot emit into a running simulator session.
  const feed = await startFixture(0);
  const clients: ReturnType<typeof connectPreview>[] = [];
  t.after(() => {
    clients.forEach(client => client.setActive(false));
    feed.close();
  });
  function subscribe(device: Device) {
    const received: string[] = [];
    const decisions: string[] = [];
    const client = connectPreview(device, feed.port, id => received.push(id),
      (id, outcome) => decisions.push(id + ':' + outcome));
    clients.push(client);
    client.setActive(true);
    return { client, received, decisions };
  }
  return { feed, subscribe };
}

test('two listeners receive one new request, replay is idempotent and first decision wins', async t => {
  const { feed, subscribe } = await fixture(t);
  feed.emit('desktop-1');
  const ios = subscribe('ios');
  const android = subscribe('android');
  await until(() => feed.status().connected.length === 2);
  assert.deepEqual(ios.received, []);
  const id = feed.emit();
  feed.emit(id);
  await until(() => Object.keys(feed.status().requests[1].receivedMs).length === 2);
  for (const device of [ios, android]) assert.deepEqual(device.received, [id]);
  const result = await Promise.all([ios.client.decide(id, 'approved'), android.client.decide(id, 'rejected')]);
  assert.equal(result.filter(Boolean).length, 1);
  const winner = result[0] ? ios : android;
  const peer = result[0] ? android : ios;
  const outcome = result[0] ? 'approved' : 'rejected';
  await until(() => peer.decisions.length === 1);
  assert.deepEqual(winner.decisions, []);
  assert.deepEqual(peer.decisions, [id + ':' + outcome]);
  assert.equal(feed.status().requests[1].outcome, outcome);
  await assert.rejects(peer.client.decide(id, 'rejected'));
});

test('automatic reconnect and foreground resume recover missed changes, never duplicate them', async t => {
  const { feed, subscribe } = await fixture(t);
  const ios = subscribe('ios');
  const android = subscribe('android');
  await until(() => feed.status().connected.length === 2);
  feed.disconnect();
  await until(() => feed.status().connected.length === 0);
  const id = feed.emit();
  await until(() => ios.received.length === 1 && android.received.length === 1);
  android.client.setActive(false);
  await until(() => feed.status().connected.length === 1);
  await assert.rejects(android.client.decide(id, 'approved'));
  assert.equal(await ios.client.decide(id, 'scheduled'), true);
  const next = feed.emit();
  android.client.setActive(true);
  await until(() => android.received.length === 2);
  assert.deepEqual(android.received, [id, next]);
  assert.deepEqual(android.decisions, [id + ':scheduled']);
});

test('wrong origin, wrong account, arbitrary data and unknown IDs fail closed', async t => {
  const { feed } = await fixture(t);
  assert.throws(() => feed.emit('unknown'));
  assert.equal(decodeSnapshot('snapshot:pending'), null);
  assert.equal(decodeSnapshot('snapshot:arbitrary,-,-,-,-,-,-,-'), null);
  for (const [route, origin] of [[path + '/ios', 'https://example.org'], ['/another-account/ios', undefined]]) {
    await new Promise<void>((resolve, reject) => {
      const ws = new CustomSocket('ws://' + host + ':' + feed.port + route, protocol, { origin });
      ws.once('open', () => { ws.terminate(); reject(new Error('Untrusted subscription accepted')); });
      ws.once('error', error => /403/.test(error.message) ? resolve() : reject(error));
    });
  }
  assert.deepEqual(feed.status().requests, []);
});
