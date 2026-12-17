import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceGrant, pairing } from '../src/auth/deviceGrant.ts';

const id = '12345678-0000-4000-8000-123456789abc';
const provision = { userId: id, workspaceId: id, inboxIds: [id], refresh: 'initial', anonKey: 'public' };
const owner = { id, email: 'mobile@fixture.invalid', app_metadata: { fixture: 'mobile-v1' } };

const snapshot = { user: { id }, workspaceId: id, noDelivery: true };
const decision = { id, action: 'approve', revision: 1, mailboxId: id, createdAt: '2026-01-01T00:00:00Z' };

function endpoint(user = owner, marker = 'eu-staging:staging.mcpemails.com', response = snapshot) {
  const calls: string[] = [];
  const mock: typeof fetch = async (input, init) => {
    const url = String(input);
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    assert.equal(new URL(url).origin, 'https://staging.mcpemails.com');
    calls.push(url);
    assert.equal(init?.cache, 'no-store');
    if (url.includes('/api/mobile/')) {
      const headers = new Headers(init?.headers);
      const probe = !headers.has('Authorization');
      if (probe) {
        assert.equal(url, 'https://staging.mcpemails.com/api/mobile/settings');
        assert.equal(init?.body, undefined);
      } else {
        assert.equal(headers.get('Authorization'), 'Bearer temporary');
        if (init?.method === 'PATCH') {
          assert.ok(url.endsWith('/api/mobile/settings/approval'));
          assert.deepEqual(JSON.parse(String(init.body)), decision);
        }
      }
      return Object.defineProperty(Response.json(probe ? {} : response, {
        status: probe ? 401 : 200, headers: { 'x-mcpemails-mobile': 'settings-v1' },
      }), 'url', { value: url });
    }
    const isMarker = url.endsWith('/.well-known/eu-staging');
    if (!isMarker) {
      assert.ok(url.endsWith('/auth/v1/token?grant_type=refresh_token'));
      assert.deepEqual(JSON.parse(String(init?.body)), { refresh_token: provision.refresh });
    }
    return Object.defineProperty(new Response(isMarker ? marker : JSON.stringify({
      user, access_token: 'temporary', refresh_token: 'rotated', expires_in: 900,
    })), 'url', { value: url });
  };
  return { mock, calls };
}

test('a paired phone rotates its grant, uses hosted reads and writes and drops access on sign out', async () => {
  const { mock, calls } = endpoint();
  let saved = '';
  const grant = await deviceGrant(mock, pairing(JSON.stringify(provision)), async value => { saved = value.refresh; }, () => {});
  assert.equal(saved, 'rotated');
  await assert.rejects(grant.request('/settings/approval', { method: 'PATCH' }));
  await assert.rejects(grant.request('/settings/unsupported', { method: 'PATCH', body: decision }));
  assert.deepEqual(await grant.request('/settings'), snapshot);
  assert.deepEqual(await grant.request('/settings/approval', { method: 'PATCH', body: decision }), snapshot);
  grant.signOut();
  await assert.rejects(grant.request('/settings'));
  assert.deepEqual(calls.map(url => new URL(url).pathname), [
    '/.well-known/eu-staging', '/auth/v1/token', '/api/mobile/settings',
    '/api/mobile/settings', '/api/mobile/settings/approval',
  ]);
});

test('pairing rejects passwords, a missing EU marker, a personal account or missing fixture marker', async () => {
  assert.throws(() => pairing(JSON.stringify({ ...provision, password: 'x' })));
  for (const invalid of [endpoint(owner, 'unexpected'), endpoint({ ...owner, email: 'other@example.org' }),
    endpoint({ ...owner, app_metadata: { fixture: 'other' } })]) {
    let saved = false;
    await assert.rejects(deviceGrant(invalid.mock, provision, async () => { saved = true; }, () => {}));
    assert.equal(saved, false);
  }
});

test('a paired grant rejects another user, a different workspace and a delivery-enabled account', async () => {
  const other = '12345678-0000-4000-8000-123456789def';
  for (const response of [{ ...snapshot, user: { id: other } }, { ...snapshot, workspaceId: other },
    { ...snapshot, noDelivery: false }]) {
    const { mock } = endpoint(owner, undefined, response);
    const grant = await deviceGrant(mock, provision, async () => {}, () => {});
    await assert.rejects(grant.request('/settings'));
    grant.signOut();
  }
});

test('paired extension publishes the real access grant only for the paired workspace', async () => {
  const { developmentLogin } = await import('../src/auth/developmentLogin.ts');
  const { mock } = endpoint();
  const local = developmentLogin(mock, async () => true, (transport, ended) =>
    deviceGrant(transport, provision, async () => {}, ended));
  const writes: string[] = [];
  const publish = (token: string) => { writes.push(token); return true; };
  assert.equal(local.publishApproval(id, id, publish), false);
  await local.controller.signInDevelopment();
  assert.equal(local.publishApproval('other', id, publish), false);
  assert.equal(local.publishApproval(id, 'other', publish), false);
  assert.equal(local.publishApproval(id, id, publish), true);
  await local.controller.signOut();
  assert.equal(local.publishApproval(id, id, publish), false);
  assert.deepEqual(writes, ['temporary']);
});
