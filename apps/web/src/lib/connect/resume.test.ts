// The mailbox somebody started to connect and did not finish.
// Run with: npm run test:connect-start
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONNECT_RESUME_KEY, CONNECT_RESUME_TTL_MS, clearConnectResume, readConnectResume, rememberConnectResume, resumeReasonFor } from './resume.ts';

function storage(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}
const NOW = Date.parse('2026-12-27T10:00:00Z');
const ME = { account: 'owner@firm.example', workspace: 'ws-1' };

test('kept for the account and workspace that wrote it, in lower case', () => {
  const s = storage();
  assert.equal(rememberConnectResume(s, { ...ME, account: ' Owner@Firm.example' }, { address: ' Post@Firm.example ', kind: 'imap' }, NOW), true);
  assert.deepEqual(readConnectResume(s, ME, NOW + 1000), { address: 'post@firm.example', kind: 'imap', reason: null });
});

test('the next person on the computer does not get it, and it is gone', () => {
  const s = storage();
  rememberConnectResume(s, ME, { address: 'post@firm.example' }, NOW);
  assert.equal(readConnectResume(s, { ...ME, account: 'someone@else.example' }, NOW), null);
  assert.equal(s.held.size, 0);
  rememberConnectResume(s, ME, { address: 'post@firm.example' }, NOW);
  assert.equal(readConnectResume(s, { ...ME, account: null }, NOW), null, 'no account, no record');
  assert.equal(s.held.size, 0);
});

test('another workspace of the same account does not get it, and it is still there on the way back', () => {
  const s = storage();
  rememberConnectResume(s, ME, { address: 'post@firm.example' }, NOW);
  for (const workspace of ['ws-2', null]) assert.equal(readConnectResume(s, { ...ME, workspace }, NOW), null, String(workspace));
  assert.equal(readConnectResume(s, ME, NOW)?.address, 'post@firm.example');
});

test('a week, and not from the future', () => {
  for (const [at, live] of [[NOW - CONNECT_RESUME_TTL_MS + 1, true], [NOW - CONNECT_RESUME_TTL_MS, false], [NOW + 5000, false]] as const) {
    const s = storage();
    rememberConnectResume(s, ME, { address: 'post@firm.example' }, at);
    assert.equal(readConnectResume(s, ME, NOW) !== null, live, String(at - NOW));
  }
});

test('a refusal stays with its address, and goes with another one or a new answer', () => {
  const s = storage();
  const reason = () => readConnectResume(s, ME, NOW)?.reason;
  rememberConnectResume(s, ME, { address: 'post@firm.example', reason: 'password' }, NOW);
  rememberConnectResume(s, ME, { address: 'POST@firm.example' }, NOW);
  assert.equal(reason(), 'password');
  rememberConnectResume(s, ME, { address: 'post@firm.example', reason: null }, NOW);
  assert.equal(reason(), null, 'the last attempt ended in something else');
  rememberConnectResume(s, ME, { address: 'post@firm.example', reason: 'unreachable' }, NOW);
  rememberConnectResume(s, ME, { address: 'other@firm.example' }, NOW);
  assert.equal(reason(), null);
});

test('nothing but these fields is ever written', () => {
  const s = storage();
  rememberConnectResume(s, ME, { address: 'post@firm.example', kind: 'imap', reason: 'password', password: 'secret', error: 'x' } as never, NOW);
  assert.deepEqual(Object.keys(JSON.parse(s.held.get(CONNECT_RESUME_KEY)!)).sort(), ['account', 'address', 'at', 'kind', 'reason', 'v', 'workspace']);
});

test('not kept: half an address, a mailbox that can never connect, no account, no storage', () => {
  const s = storage();
  assert.equal(rememberConnectResume(s, ME, { address: 'post@' }, NOW), false);
  assert.equal(rememberConnectResume(s, ME, { address: 'me@proton.me', kind: 'proton' }, NOW), false);
  assert.equal(rememberConnectResume(s, { ...ME, account: '' }, { address: 'post@firm.example' }, NOW), false);
  assert.equal(rememberConnectResume(s, { ...ME, workspace: null }, { address: 'post@firm.example' }, NOW), false);
  assert.equal(rememberConnectResume(null, ME, { address: 'post@firm.example' }, NOW), false);
  assert.equal(s.held.size, 0);
});

test('nonsense in storage reads as nothing and is removed', () => {
  for (const junk of ['{', 'null', '[]', '"x"', '{"v":2}', JSON.stringify({ v: 1, at: NOW, ...ME, address: 'nope' })]) {
    const s = storage({ [CONNECT_RESUME_KEY]: junk });
    assert.equal(readConnectResume(s, ME, NOW), null, junk);
    assert.equal(s.held.size, 0, junk);
  }
  const odd = storage({ [CONNECT_RESUME_KEY]: JSON.stringify({ v: 1, at: NOW, ...ME, address: 'a@b.example', kind: '<img>', reason: 'x' }) });
  assert.deepEqual(readConnectResume(odd, ME, NOW), { address: 'a@b.example', kind: null, reason: null });
});

test('blocked site data breaks nothing', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(rememberConnectResume(blocked, ME, { address: 'post@firm.example' }, NOW), false);
  assert.equal(readConnectResume(blocked, ME, NOW), null);
  clearConnectResume(blocked);
});

test('which refusals the first screen has a sentence for', () => {
  assert.equal(resumeReasonFor({ code: 'auth_failed', reason: 'app_password_required' }), 'password');
  assert.equal(resumeReasonFor({ code: 'auth_failed' }), 'password');
  assert.equal(resumeReasonFor({ code: 'auth_failed', reason: 'imap_disabled' }), null, 'another password would not help');
  assert.equal(resumeReasonFor({ code: 'connection_timeout' }), 'unreachable');
  assert.equal(resumeReasonFor({ code: 'host_not_found' }), 'unreachable');
  assert.equal(resumeReasonFor({ code: 'tls_handshake_failed' }), null);
  assert.equal(resumeReasonFor({}), null);
});
