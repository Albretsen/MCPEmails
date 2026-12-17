import { localAuth } from '../src/auth/localAuth.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { backTo, initialSetup, reduceSetup, setupHistory, assistants } from '../src/onboarding/model.ts';
import { readerEnabled, readSummary, summaryEndpoint } from '../src/attention/account.ts';
import { createSession } from '../src/auth/session.ts';

test('mailbox and assistant can be deferred, no sample decision is scheduled', () => {
  const assistant = reduceSetup(initialSetup(true), {type: 'skip'});
  const last = reduceSetup(assistant, {type: 'skip'});
  assert.deepEqual(setupHistory(last), ['mailbox','assistant','approvals']);
  assert.equal(reduceSetup(last, {type:'next'}), last);
  assert.equal(backTo(last, 'assistant').step, 'assistant');
  for (const name of assistants) {
    const selected = reduceSetup(assistant, {type:'assistant', assistant:name});
    assert.equal(reduceSetup(selected, {type:'next'}).step, 'approvals');
  }
});

const summary = { mailboxConnected: true, pendingCount: 1, failedCount: 0, disconnectedCount: 0 };
const signal = new AbortController().signal;
function response(data: unknown, status = 200): typeof fetch {
  return async (url, options) => {
    assert.equal(url, summaryEndpoint);
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.credentials, 'omit');
    const bearer = new Headers(options?.headers).get('authorization');
    if (bearer) assert.equal(bearer, 'Bearer local');
    const result = Response.json(bearer ? data : {}, {
      status: bearer ? status : 401, headers: { 'x-mcpemails-mobile': 'attention-v1' },
    });
    Object.defineProperty(result, 'url', {value: summaryEndpoint});
    return result;
  };
}
test('summary returns counts only and never treats missing data or wrong identity as all clear', async () => {
  const payload = { ...summary, userId:'A', extra: true };
  assert.deepEqual(await readSummary(response(payload), 'A', 'local', signal, () => true), summary);
  for (const bad of [null, {}, {...payload,userId:'B'}, {...payload,pendingCount:-1}, {...payload,failedCount:0.5}]) {
    await assert.rejects(readSummary(response(bad), 'A', 'local', signal, () => true));
  }
  await assert.rejects(readSummary(response(payload,404), 'A','local',signal, () => true));
});

test('a late response after sign out is discarded', async () => {
  const pending = Promise.withResolvers<typeof summary>();
  const session = createSession({ ...localAuth, authenticate: async () => ({
    id:'a', access:'local', email:'a@example.com', refresh:'test', expiresAt: Date.now()+120000,
  }), revoke: async () => {} }, {
    load: async () => null, save: async () => {}, remove: async () => {}, verify: async () => true,
  }, () => pending.promise);
  await assert.rejects(session.attention(signal));
  await session.retry();
  await session.signIn('a@example.com','local');
  const result = session.attention(signal);
  await session.signOut();
  pending.resolve(summary);
  await assert.rejects(result);
});

test('Attention requires a staging development build and supports explicit opt-out', () => {
  assert.equal(readerEnabled(true, 'staging', 'enabled'), true);
  assert.equal(readerEnabled(true, 'staging'), true);
  assert.equal(readerEnabled(true, 'staging', 'disabled'), false);
  assert.equal(readerEnabled(true, 'staging', 'true'), false);
  assert.equal(readerEnabled(false, 'staging', 'enabled'), false);
  for (const env of [undefined, 'fixture', 'production']) {
    assert.equal(readerEnabled(true, env, 'enabled'), false);
  }
});

test('no bearer on a missing route, redirect, unmarked response or stale session', async () => {
  for (const issue of ['404', 'redirect', 'unmarked', 'origin', 'logout', 'abort']) {
    const controller = new AbortController();
    let current = true;
    let calls = 0;
    const request: typeof fetch = async (_, options) => {
      calls++;
      assert.equal(new Headers(options?.headers).has('authorization'), false);
      const probe = Response.json({}, {
        status: issue === '404' ? 404 : 401,
        headers: issue === 'unmarked' ? {} : { 'x-mcpemails-mobile': 'attention-v1' },
      });
      Object.defineProperty(probe, 'url', {value: issue === 'origin' ? 'https://example.invalid' : summaryEndpoint});
      Object.defineProperty(probe, 'redirected', {value: issue === 'redirect'});
      if (issue === 'logout') current = false;
      if (issue === 'abort') controller.abort();
      return probe;
    };
    await assert.rejects(readSummary(request, 'A', 'local', controller.signal, () => current));
    assert.equal(calls, 1);
  }
});
