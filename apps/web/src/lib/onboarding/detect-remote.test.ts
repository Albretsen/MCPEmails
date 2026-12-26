// One question per domain, and a failed one is asked again.
// Run with: npm run test:connect-start
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectRemote } from './detect-remote.ts';

function stub(t: { after: (fn: () => void) => void }, answer: () => unknown) {
  const asked: string[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { asked.push(url); return answer(); }) as never;
  t.after(() => { globalThis.fetch = previous; });
  return asked;
}
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

test('two callers, one request, the same answer', async (t) => {
  const detection = { kind: 'imap', label: 'IONOS' };
  const asked = stub(t, () => ok({ detection }));
  const answers = await Promise.all([detectRemote('one.example'), detectRemote('one.example')]);
  assert.deepEqual(answers, [detection, detection]);
  await detectRemote('one.example');
  assert.deepEqual(asked, ['/api/onboarding/detect?domain=one.example']);
});

test('a domain with other letters is asked for by its name in DNS', async (t) => {
  const asked = stub(t, () => ok({ detection: { kind: 'imap' } }));
  await detectRemote('bjørnsen.example');
  assert.deepEqual(asked, ['/api/onboarding/detect?domain=xn--bjrnsen-r1a.example']);
});

test('no answer rejects, and the next try asks again', async (t) => {
  let reply: unknown = { ok: false, status: 429, json: async () => ({}) };
  const asked = stub(t, () => reply);
  await assert.rejects(detectRemote('two.example'), /429/);
  reply = ok({ nothing: true });
  await assert.rejects(detectRemote('two.example'), /shape/);
  reply = ok({ detection: { kind: 'imap' } });
  assert.equal((await detectRemote('two.example')).kind, 'imap');
  assert.equal(asked.length, 3);
});
