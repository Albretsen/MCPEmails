// ---------------------------------------------------------------------------
// Mailboxes that move into a leaver's own workspace respect its plan's inbox
// cap: above it they are parked (never deleted), the mailbox that was already
// there stays active, and any protection (grandfather, comp, referral month)
// or failed read parks nothing.
//
// Run: npm run test:park-moved-mailboxes
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';
import { inboxCapForWorkspace, parkMovedMailboxes } from '@/lib/workspace/park-moved-mailboxes';

const WS = '00000000-0000-4000-8000-0000000000a1';
const OWNER = '00000000-0000-4000-8000-0000000000c1';

function inbox(id: string, createdAt: string) {
  return { id, workspace_id: WS, created_at: createdAt, deleted_at: null, parked_at: null, parked_reason: null };
}

function world(plan: string, entitlements: Array<Record<string, unknown>> = []) {
  const db = new FakeSupabase();
  db.seed('workspaces', [{ id: WS, plan, owner_id: OWNER, pro_unlimited_inboxes_exempt: false, deleted_at: null }]);
  db.seed('user_usage_entitlements', entitlements.map((e) => ({ user_id: OWNER, ...e })));
  db.seed('pricing_switches', [{ key: 'pro_inbox_cap', enabled: true }]);
  db.seed('inboxes', [
    inbox('own', '2026-03-01T00:00:00.000Z'),
    inbox('moved-1', '2026-01-01T00:00:00.000Z'),
    inbox('moved-2', '2026-02-01T00:00:00.000Z'),
  ]);
  // The moved ones are the busy ones: ranking must still keep 'own' first.
  db.onRpc('workspace_inbox_activity', () => ({
    data: [
      { inbox_id: 'moved-1', calls: 90, last_success_at: null },
      { inbox_id: 'moved-2', calls: 40, last_success_at: null },
    ],
    error: null,
  }));
  return db;
}

const parkedIds = (db: FakeSupabase) =>
  db.table('inboxes').filter((r) => r.parked_at != null).map((r) => r.id).sort();

test('Free (1 inbox): the mailbox already there stays, both moved ones are parked, none deleted', async () => {
  const db = world('free');
  const parked = await parkMovedMailboxes(asClient(db), WS, ['moved-1', 'moved-2']);
  assert.deepEqual([...parked].sort(), ['moved-1', 'moved-2']);
  assert.deepEqual(parkedIds(db), ['moved-1', 'moved-2']);
  assert.ok(db.table('inboxes').every((r) => r.deleted_at == null), 'nothing deleted');
});

test('a plan with room parks nothing', async () => {
  const db = world('personal');
  assert.equal(await inboxCapForWorkspace(asClient(db), WS), 3);
  assert.deepEqual(await parkMovedMailboxes(asClient(db), WS, ['moved-1', 'moved-2']), []);
});

test('grandfathered, comped or on a referral month: no cap applies the way Free would', async () => {
  const grandfathered = world('free', [{ kind: 'grandfather', unlimited_inboxes: true, expires_at: null, referral_personal_until: null }]);
  assert.equal(await inboxCapForWorkspace(asClient(grandfathered), WS), null);
  const comped = world('free', [{ kind: 'comped_scale', unlimited_inboxes: false, expires_at: null, referral_personal_until: null }]);
  assert.equal(await inboxCapForWorkspace(asClient(comped), WS), null);
  const referral = world('free', [{ kind: 'referral', unlimited_inboxes: false, expires_at: null, referral_personal_until: '2099-01-01T00:00:00.000Z' }]);
  assert.equal(await inboxCapForWorkspace(asClient(referral), WS), 3, 'counts as Personal');
});

test('nothing moved, no target, or a failed read: nothing parked', async () => {
  const db = world('free');
  assert.deepEqual(await parkMovedMailboxes(asClient(db), WS, []), []);
  assert.deepEqual(await parkMovedMailboxes(asClient(db), null, ['moved-1']), []);
  db.failOnce('user_usage_entitlements', { message: 'boom' });
  assert.deepEqual(await parkMovedMailboxes(asClient(db), WS, ['moved-1', 'moved-2']), []);
  assert.deepEqual(parkedIds(db), []);
});
