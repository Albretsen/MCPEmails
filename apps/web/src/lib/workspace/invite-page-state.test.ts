// Every invite link resolves to a screen with a next step (MCPE-8).
import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveInvitePageState, sameAddress, switchAccountHref } from '@/lib/workspace/invite-page-state';

const now = new Date('2026-12-01T12:00:00Z');
const live = { email: 'Kari@Example.com', expires_at: '2026-12-05T00:00:00Z', accepted_at: null };

test('a live invite: signed out, or signed in as the invited address (any case)', () => {
  assert.equal(resolveInvitePageState({ invite: live, tombstone: null, userEmail: null, isMember: false, now }), 'live');
  assert.equal(resolveInvitePageState({ invite: live, tombstone: null, userEmail: ' kari@example.com', isMember: false, now }), 'live');
});

test('signed in as another address is the wrong-account screen', () => {
  assert.equal(
    resolveInvitePageState({ invite: live, tombstone: null, userEmail: 'kari.personal@gmail.com', isMember: false, now }),
    'wrong_account',
  );
});

test('already a member wins over every other state', () => {
  assert.equal(resolveInvitePageState({ invite: live, tombstone: null, userEmail: 'x@y.com', isMember: true, now }), 'already_member');
  assert.equal(
    resolveInvitePageState({ invite: { ...live, accepted_at: '2026-11-30T00:00:00Z' }, tombstone: null, userEmail: 'kari@example.com', isMember: true, now }),
    'already_member',
  );
  assert.equal(resolveInvitePageState({ invite: null, tombstone: { reason: 'revoked' }, userEmail: 'a@b.co', isMember: true, now }), 'already_member');
});

test('used and expired invites', () => {
  assert.equal(
    resolveInvitePageState({ invite: { ...live, accepted_at: '2026-11-30T00:00:00Z' }, tombstone: null, userEmail: null, isMember: false, now }),
    'used',
  );
  assert.equal(
    resolveInvitePageState({ invite: { ...live, expires_at: '2026-12-01T12:00:00Z' }, tombstone: null, userEmail: 'other@x.com', isMember: false, now }),
    'expired',
  );
});

test('tombstones name why the link is dead; nothing at all is not found', () => {
  for (const reason of ['expired', 'revoked', 'replaced'] as const) {
    assert.equal(resolveInvitePageState({ invite: null, tombstone: { reason }, userEmail: null, isMember: false, now }), reason);
  }
  assert.equal(resolveInvitePageState({ invite: null, tombstone: { reason: 'weird' }, userEmail: null, isMember: false, now }), 'not_found');
  assert.equal(resolveInvitePageState({ invite: null, tombstone: null, userEmail: null, isMember: false, now }), 'not_found');
});

test('address comparison and the switch link', () => {
  assert.equal(sameAddress('A@B.com', 'a@b.com '), true);
  assert.equal(sameAddress(null, 'a@b.com'), false);
  assert.equal(switchAccountHref('abc123'), '/login?redirect=%2Finvite%2Fabc123');
});
