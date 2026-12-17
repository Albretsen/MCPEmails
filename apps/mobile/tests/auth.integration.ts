import { localAuth } from '../src/auth/localAuth.ts';
/// <reference types="node" />
// Explicit opt-in. Run only with our isolated GoTrue container on localhost.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidSession, AuthError } from '../src/auth/api.ts';
import { createSession, type Saved } from '../src/auth/session.ts';
import { destination } from '../src/attention/model.ts';

test('GoTrue signup, wrong password, login, rotation and single-device logout', async () => {
  const email = randomUUID() + '@example.com';
  const password = randomUUID();
  const created = await localAuth.authenticate(true, email, password);
  await assert.rejects(localAuth.authenticate(false, email, randomUUID()), AuthError);
  const login = await localAuth.authenticate(false, email, password);
  assert.ok(login.id === created.id);
  const rotated = await localAuth.refresh(login.refresh);
  assert.ok(rotated.refresh !== login.refresh);
  await localAuth.revoke(rotated.access);
  await assert.rejects(localAuth.refresh(rotated.refresh), InvalidSession);
  const other = await localAuth.refresh(created.refresh);
  assert.ok(other.id === created.id);
  await localAuth.revoke(other.access);
});

test('real local password login, restored account home, preview lock and logout routing', async () => {
  const email = randomUUID() + '@example.com';
  const password = randomUUID();
  const account = await localAuth.authenticate(true, email, password);
  await localAuth.revoke(account.access);
  let record: Saved | null = null;
  const device = {
    save: async (saved: Saved) => { record = saved; },
    load: async () => record,
    remove: async () => { record = null; },
    verify: async () => true,
  };
  let session = createSession(localAuth, device);
  const route = (guest = false) => destination(session.snapshot().status, guest, true);
  await session.retry();
  assert.equal(route(), 'signIn');
  try {
    await session.signIn(email, password);
    assert.equal(route(), 'home');
    assert.equal(session.consumeFreshSignIn(), true);
    session = createSession(localAuth, device);
    await session.retry();
    assert.equal(route(), 'home');
    assert.equal(session.consumeFreshSignIn(), false);
    await session.setLockEnabled(true);
    session.lockForPreview();
    assert.equal(route(true), 'preview');
    assert.equal(route(), 'session');
    await session.unlock();
    assert.equal(route(), 'home');
    assert.equal(session.consumeFreshSignIn(), false);
  } finally {
    await session.signOut();
  }
  assert.equal(route(), 'signIn');
  assert.equal(record, null);
});
