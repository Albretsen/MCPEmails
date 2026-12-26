// ---------------------------------------------------------------------------
// Membership teardown reaches the OAuth half of a member's credentials.
//
// Removal and leave used to revoke api_keys only, and demotion to viewer
// revoked over-scoped api_keys only. Pending authorization codes and refresh
// chains were untouched, so an ex-member could redeem a code minted minutes
// earlier, and a LEGACY chain (api_key_id NULL) would mint a brand-new key on
// its next refresh. The property asserted here is the state of every table
// afterwards, not which calls were made.
//
// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
//        src/lib/workspace/membership.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';
import {
  removeWorkspaceMember,
  revokeApiKeysBeyondViewerScopes,
} from '@/lib/workspace/membership';

const WS = 'ws-team';
const OTHER_WS = 'ws-own';
const USER = 'user-leaving';
const COLLEAGUE = 'user-staying';

type Row = Record<string, unknown>;

function world(): FakeSupabase {
  const db = new FakeSupabase();
  db.seed('workspace_members', [
    { workspace_id: WS, user_id: USER, role: 'admin' },
    { workspace_id: WS, user_id: COLLEAGUE, role: 'member' },
    { workspace_id: OTHER_WS, user_id: USER, role: 'owner' },
  ]);
  db.seed('api_keys', [
    { key: 'write', workspace_id: WS, created_by: USER, scopes: ['read:email', 'send:email'], deleted_at: null },
    { key: 'read-oauth', workspace_id: WS, created_by: USER, scopes: ['read:email', 'openid', 'email'], deleted_at: null },
    { key: 'colleague', workspace_id: WS, created_by: COLLEAGUE, scopes: ['send:email'], deleted_at: null },
    { key: 'own-ws', workspace_id: OTHER_WS, created_by: USER, scopes: ['send:email'], deleted_at: null },
  ]);
  const keyId = (k: string) => db.table('api_keys').find((r) => r.key === k)!.id;
  db.seed('oauth_refresh_tokens', [
    { chain: 'write', workspace_id: WS, user_id: USER, scopes: ['read:email', 'send:email'], api_key_id: keyId('write'), revoked_at: null },
    { chain: 'read', workspace_id: WS, user_id: USER, scopes: ['read:email', 'openid'], api_key_id: keyId('read-oauth'), revoked_at: null },
    { chain: 'legacy-write', workspace_id: WS, user_id: USER, scopes: ['send:email'], api_key_id: null, revoked_at: null },
    { chain: 'legacy-read', workspace_id: WS, user_id: USER, scopes: ['read:email'], api_key_id: null, revoked_at: null },
    { chain: 'colleague', workspace_id: WS, user_id: COLLEAGUE, scopes: ['send:email'], api_key_id: keyId('colleague'), revoked_at: null },
    { chain: 'own-ws', workspace_id: OTHER_WS, user_id: USER, scopes: ['send:email'], api_key_id: keyId('own-ws'), revoked_at: null },
  ]);
  db.seed('oauth_auth_codes', [
    { code: 'pending-write', workspace_id: WS, user_id: USER, scopes: ['send:email'] },
    { code: 'pending-read', workspace_id: WS, user_id: USER, scopes: ['read:email', 'openid'] },
    { code: 'colleague', workspace_id: WS, user_id: COLLEAGUE, scopes: ['send:email'] },
    { code: 'own-ws', workspace_id: OTHER_WS, user_id: USER, scopes: ['send:email'] },
  ]);
  // The SQL itself is covered by supabase/tests/member_leave_and_ownership.sql.
  db.rpcs.set('move_member_mailboxes_on_leave', (_args, store) => {
    const stillMember = store.table('workspace_members').some((r) => r.workspace_id === WS && r.user_id === USER);
    return {
      data: {
        target_workspace_id: OTHER_WS,
        target_created: false,
        moved_inbox_ids: stillMember ? ['inbox-private'] : [],
        disconnected_duplicate_ids: [],
        company_inboxes_handed_over: 1,
      },
      error: null,
    };
  });
  return db;
}

const liveKeys = (db: FakeSupabase) =>
  db.table('api_keys').filter((r: Row) => r.deleted_at == null).map((r: Row) => r.key).sort();
const liveChains = (db: FakeSupabase) =>
  db.table('oauth_refresh_tokens').filter((r: Row) => r.revoked_at == null).map((r: Row) => r.chain).sort();
const codes = (db: FakeSupabase) => db.table('oauth_auth_codes').map((r: Row) => r.code).sort();

test('removal revokes keys, refresh chains (legacy too) and pending codes in that workspace only', async () => {
  const db = world();
  const { error } = await removeWorkspaceMember(asClient(db), WS, USER);
  assert.equal(error, null);

  assert.deepEqual(liveKeys(db), ['colleague', 'own-ws']);
  assert.deepEqual(liveChains(db), ['colleague', 'own-ws'], 'every chain of the leaver in WS ends, legacy ones included');
  assert.deepEqual(codes(db), ['colleague', 'own-ws'], 'pending codes of the leaver in WS are gone');
  assert.deepEqual(
    db.table('workspace_members').map((r: Row) => `${r.workspace_id}:${r.user_id}`).sort(),
    [`${OTHER_WS}:${USER}`, `${WS}:${COLLEAGUE}`],
  );
});

test('removal moves mailboxes while the person is still a member, and reports it', async () => {
  const db = world();
  const { error, mailboxes } = await removeWorkspaceMember(asClient(db), WS, USER);
  assert.equal(error, null);
  assert.deepEqual(db.rpcCalls.map((c) => c.fn), ['move_member_mailboxes_on_leave']);
  assert.deepEqual(db.rpcCalls[0].args, { p_workspace_id: WS, p_user_id: USER });
  assert.deepEqual(mailboxes, {
    targetWorkspaceId: OTHER_WS,
    targetCreated: false,
    movedInboxIds: ['inbox-private'],
    disconnectedDuplicateIds: [],
    companyInboxesHandedOver: 1,
  });
});

test('removal keeps the membership when the mailbox move fails', async () => {
  const db = world();
  db.rpcs.set('move_member_mailboxes_on_leave', () => ({ data: null, error: { message: 'boom' } }));
  const { error } = await removeWorkspaceMember(asClient(db), WS, USER);
  assert.ok(error);
  assert.ok(db.table('workspace_members').some((r: Row) => r.workspace_id === WS && r.user_id === USER));
});

/** Keys from the inbox host carry a directory_grant, and the CHECK on it refuses an empty inbox_ids. */
function inboxHostWorld(): FakeSupabase {
  const db = world();
  db.seed('inboxes', [
    { id: 'mine', workspace_id: WS, owner_user_id: USER, visibility: 'private', deleted_at: null },
    { id: 'mine-too', workspace_id: WS, owner_user_id: USER, visibility: 'private', deleted_at: null },
    { id: 'mine-gone', workspace_id: WS, owner_user_id: USER, visibility: 'private', deleted_at: '2026-01-01' },
    { id: 'mine-shared', workspace_id: WS, owner_user_id: USER, visibility: 'company', deleted_at: null },
    { id: 'theirs', workspace_id: WS, owner_user_id: COLLEAGUE, visibility: 'private', deleted_at: null },
  ]);
  const key = (name: string, inbox_ids: string[] | null, over: Row = {}) => ({
    key: name, workspace_id: WS, created_by: COLLEAGUE, scopes: ['read:email'], inbox_ids, directory_grant: inbox_ids, deleted_at: null, ...over,
  });
  db.seed('api_keys', [
    key('host-mine', ['mine'], { created_by: USER }),
    key('host-colleague', ['mine', 'mine-too']),
    key('host-revoked', ['mine'], { deleted_at: '2026-02-02' }),
    key('host-shared', ['mine', 'mine-shared']),
    key('host-disconnected', ['mine', 'mine-gone']),
    key('host-theirs', ['theirs']),
    key('main', ['mine'], { directory_grant: null }),
  ]);
  // The key steps of the SQL function, with the CHECK it runs into.
  db.rpcs.set('move_member_mailboxes_on_leave', (_args, store) => {
    const gone = store.table('inboxes')
      .filter((r) => r.workspace_id === WS && r.owner_user_id === USER && r.visibility === 'private' && !r.deleted_at).map((r) => r.id);
    const next = store.table('api_keys').filter((r) => r.workspace_id === WS)
      .filter((r) => (r.inbox_ids as string[] | null | undefined)?.some((id) => gone.includes(id)))
      .map((r) => ({ row: r, left: (r.inbox_ids as string[]).filter((id) => !gone.includes(id)) }));
    if (next.some(({ row, left }) => row.directory_grant && left.length === 0)) {
      return { data: null, error: { code: '23514', message: 'violates check constraint "directory_explicit_grant"' } };
    }
    for (const { row, left } of next) {
      row.inbox_ids = left;
      if (left.length === 0) row.deleted_at ??= 'now';
    }
    return { data: { moved_inbox_ids: gone }, error: null };
  });
  return db;
}

test('removal is not stopped by inbox-host keys that lose their last mailbox', async () => {
  const db = inboxHostWorld();
  const { error, mailboxes } = await removeWorkspaceMember(asClient(db), WS, USER);
  assert.equal(error, null);
  assert.deepEqual(mailboxes?.movedInboxIds, ['mine', 'mine-too']);
  assert.ok(!db.table('workspace_members').some((r: Row) => r.workspace_id === WS && r.user_id === USER));

  const row = (name: string) => db.table('api_keys').find((r: Row) => r.key === name)!;
  for (const name of ['host-mine', 'host-colleague', 'host-revoked']) {
    assert.ok(row(name).deleted_at, name);
    assert.equal(row(name).directory_grant, null, name);
  }
  assert.equal(row('host-revoked').deleted_at, '2026-02-02', 'an earlier end is kept');
  assert.deepEqual(liveKeys(db), ['colleague', 'host-disconnected', 'host-shared', 'host-theirs', 'own-ws']);
  assert.deepEqual([row('host-shared').inbox_ids, row('host-shared').directory_grant], [['mine-shared'], ['mine', 'mine-shared']]);
  assert.deepEqual(row('host-theirs').directory_grant, ['theirs']);
});

test('without inbox-host keys the mailboxes are not even read', async () => {
  const db = world();
  db.failOnce('inboxes', { message: 'must not be read' });
  assert.equal((await removeWorkspaceMember(asClient(db), WS, USER)).error, null);
});

test('removal keeps the membership when the inbox-host keys cannot be read or ended', async () => {
  const db = inboxHostWorld();
  db.failOnce('inboxes', { message: 'boom' });
  assert.ok((await removeWorkspaceMember(asClient(db), WS, USER)).error);
  assert.deepEqual(db.rpcCalls, []);
  assert.ok(db.table('workspace_members').some((r: Row) => r.workspace_id === WS && r.user_id === USER));
  assert.equal((await removeWorkspaceMember(asClient(db), WS, USER)).error, null, 'and a retry goes through');
});

test('removal stops before dropping the membership if the OAuth revocation fails', async () => {
  const db = world();
  db.failOnce('oauth_auth_codes', { message: 'boom' });
  const { error } = await removeWorkspaceMember(asClient(db), WS, USER);
  assert.ok(error);
  assert.ok(
    db.table('workspace_members').some((r: Row) => r.workspace_id === WS && r.user_id === USER),
    'the membership row stays so the admin can retry',
  );
});

test('demotion to viewer revokes write keys, write chains and write codes; read-only ones survive', async () => {
  const db = world();
  const { revokedKeyIds, error } = await revokeApiKeysBeyondViewerScopes(asClient(db), WS, USER);
  assert.equal(error, null);
  assert.equal(revokedKeyIds.length, 1);

  assert.deepEqual(liveKeys(db), ['colleague', 'own-ws', 'read-oauth'], 'openid/email do not make a read key over-privileged');
  assert.deepEqual(liveChains(db), ['colleague', 'legacy-read', 'own-ws', 'read']);
  assert.deepEqual(codes(db), ['colleague', 'own-ws', 'pending-read']);
});

test('demotion reports a failure on the OAuth half instead of claiming success', async () => {
  const db = world();
  db.failOnce('oauth_refresh_tokens', { message: 'boom' });
  const { error } = await revokeApiKeysBeyondViewerScopes(asClient(db), WS, USER);
  assert.ok(error);
});
