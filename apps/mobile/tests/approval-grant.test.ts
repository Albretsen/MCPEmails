import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalGrants } from '../src/notifications/approvalGrant.ts';
import { createSession } from '../src/auth/session.ts';

const request = async <T>(): Promise<T> => { throw Error(); };
const expiry = Date.now() + 600000;
const account = { id: 'u', access: 'first', email: 'user@example.invalid', refresh: 'private', expiresAt: expiry };

function setup() {
  let visible = true;
  let current: string | undefined;
  let succeeds = true;
  const session = createSession({
    authenticate: async () => account,
    refresh: async () => ({ ...account, access: 'rotated' }),
    revoke: async () => {},
  }, {
    load: async () => null, save: async () => {}, remove: async () => {}, verify: async () => true,
  });
  const grants = approvalGrants({
    saveApprovalGrant(userId, workspaceId, token) {
      if (!succeeds) throw Error();
      current = [userId, workspaceId, token].join('/');
      return true;
    },
    clearApprovalGrant() { current = undefined; return true; },
  }, () => visible);
  const leave = grants.bind(session, request, session.publishApproval);
  return { grants, session, leave, value: () => current, background() { visible = false; },
    fail() { succeeds = false; } };
}

test('only the registered signed-in owner can publish and rotating a grant replaces its JWT', async () => {
  const f = setup();
  await f.session.retry();
  await f.session.signIn('test','test');
  assert.equal(f.value(), undefined);
  f.grants.registered(request, 'foreign', 'w');
  assert.equal(f.value(), undefined);
  f.grants.registered(async () => { throw Error(); }, 'u', 'w');
  assert.equal(f.value(), undefined);
  f.grants.registered(request, 'u', 'w');
  assert.equal(f.value(), 'u/w/first');
  await f.session.checkExpiry(expiry);
  assert.equal(f.value(), 'u/w/rotated');
  f.grants.revoke();
  assert.equal(f.value(), undefined);
  f.session.clearError();
  assert.equal(f.value(), undefined);
  f.grants.registered(request, 'u', 'new');
  assert.equal(f.value(), 'u/new/rotated');
  f.fail();
  f.grants.registered(request, 'u', 'new');
  assert.equal(f.value(), undefined);
});

test('background preserves access for the extension and logout clears before awaiting revocation', async () => {
  const f = setup();
  await f.session.retry();
  await f.session.signIn('test', 'test');
  f.grants.registered(request, 'u', 'w');
  f.background();
  f.session.background(Date.now());
  assert.equal(f.value(), 'u/w/first');
  const done = f.session.signOut();
  assert.equal(f.value(), undefined);
  await done;
});

test('enabling app lock immediately removes the shared grant even while unlocked', async () => {
  const f = setup();
  await f.session.retry();
  await f.session.signIn('test', 'test');
  f.grants.registered(request, 'u', 'w');
  await f.session.setLockEnabled(true);
  assert.equal(f.value(), undefined);
  f.grants.registered(request, 'u', 'w');
  assert.equal(f.value(), undefined);
  await f.session.setLockEnabled(false);
  assert.equal(f.value(), 'u/w/first');
  f.leave();
  assert.equal(f.value(), undefined);
});

test('per-decision verification clears the extension grant independently of app lock', async () => {
  const f = setup();
  await f.session.retry();
  await f.session.signIn('test', 'test');
  f.grants.registered(request, 'u', 'w');
  assert.equal(f.value(), 'u/w/first');
  await f.session.setVerifyDecisions(true);
  assert.equal(f.session.snapshot().lockEnabled, false);
  assert.equal(f.value(), undefined);
  f.grants.registered(request, 'u', 'w');
  assert.equal(f.value(), undefined);
  await f.session.setVerifyDecisions(false);
  assert.equal(f.value(), 'u/w/first');
});
