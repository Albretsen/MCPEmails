// ---------------------------------------------------------------------------
// Account deletion ends every stored credential at once, not at the 30-day
// purge: Google grants are revoked, tokens are gone, and nothing that belongs
// to a workspace someone else owns is touched.
//
// Run: npm run test:account-delete
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import type Stripe from 'stripe';

import { FakeSupabase, asClient } from '@/lib/billing/fake-supabase';
import { encryptToken } from '@/lib/crypto';
import { softDeleteAccount } from '@/lib/account/soft-delete-account';

process.env.ENCRYPTION_KEY ??= 'b'.repeat(64);

const USER = 'user-leaving';
const COLLEAGUE = 'user-staying';
const OWN = 'ws-own';
const TEAM = 'ws-team';
const CLIENTS = {
  GMAIL_CLIENT_ID: '100-mail.apps.example',
  GMAIL_CLIENT_SECRET: 'x',
  GOOGLE_CONNECTIONS_CLIENT_ID: '200-connections.apps.example',
  GOOGLE_CONNECTIONS_CLIENT_SECRET: 'x',
  CLOUD_STORAGE_GOOGLE_CLIENT_ID: '300-drive.apps.example',
  CLOUD_STORAGE_GOOGLE_CLIENT_SECRET: 'x',
};

type Row = Record<string, unknown>;

const inbox = (id: string, workspace: string, owner: string, visibility: string, email: string, extra: Row = {}): Row => ({
  id, workspace_id: workspace, owner_user_id: owner, visibility, email_address: email, provider: 'gmail', imap_host: null,
  oauth_access_token: encryptToken(`token-access-${id}`), oauth_refresh_token: encryptToken(`token-${id}`), imap_password: null,
  status: 'active', deleted_at: null, ...extra,
});
const secret = (refresh: string) => encryptToken(JSON.stringify({ refresh }));

function world(): FakeSupabase {
  const db = new FakeSupabase();
  db.seed('users', [{ id: USER, deleted_at: null }]);
  db.seed('workspaces', [
    { id: OWN, owner_id: USER, stripe_customer_id: null, acquisition_locale: null, deleted_at: null },
    { id: TEAM, owner_id: COLLEAGUE, stripe_customer_id: null, acquisition_locale: null, deleted_at: null },
  ]);
  db.seed('inboxes', [
    inbox('own', OWN, USER, 'private', 'me@example.com'),
    inbox('team-private', TEAM, USER, 'private', 'side@example.com'),
    inbox('team-private-imap', TEAM, USER, 'private', 'me@imap.example', {
      provider: 'imap', imap_host: 'imap.example', imap_password: encryptToken('pw'), oauth_access_token: null, oauth_refresh_token: null,
    }),
    inbox('team-company', TEAM, USER, 'company', 'shared@example.com'),
    inbox('team-colleague', TEAM, COLLEAGUE, 'private', 'colleague@example.com'),
  ]);
  db.seed('calendar_connections', [
    { id: 'cal-mine', workspace_id: TEAM, user_id: USER, provider: 'google', account: 'me@example.com', secret: secret('token-cal-mine') },
    { id: 'cal-graph', workspace_id: OWN, user_id: USER, provider: 'graph', account: 'me@outlook.example', secret: secret('token-graph') },
    { id: 'cal-colleague', workspace_id: TEAM, user_id: COLLEAGUE, provider: 'google', account: 'colleague@example.com', secret: secret('token-cal-colleague') },
  ]);
  db.seed('address_book_connections', [
    { id: 'book-mine', workspace_id: OWN, user_id: USER, provider: 'google', secret: secret('token-book-mine') },
    { id: 'book-colleague', workspace_id: TEAM, user_id: COLLEAGUE, provider: 'google', secret: secret('token-book-colleague') },
  ]);
  db.seed('cloud_storage_connections', [
    { id: 'drive-mine', workspace_id: OWN, user_id: USER, provider: 'google_drive', account_email: 'me@example.com', oauth_refresh_token: encryptToken('token-drive-mine') },
    { id: 'drive-colleague', workspace_id: TEAM, user_id: COLLEAGUE, provider: 'google_drive', account_email: null, oauth_refresh_token: encryptToken('token-drive-colleague') },
  ]);
  db.seed('workspace_members', [{ workspace_id: OWN, user_id: USER }, { workspace_id: TEAM, user_id: USER }]);
  return db;
}

function run(db: FakeSupabase) {
  const service = Object.assign(asClient(db), {
    auth: {
      admin: {
        updateUserById: async (id: string) => {
          db.table('users').find((row) => row.id === id)!.deleted_at = 'stamped';
          return { error: null };
        },
      },
    },
  });
  return softDeleteAccount({ service, stripe: {} as Stripe, userId: USER });
}

const ids = (db: FakeSupabase, table: string) => db.table(table).map((row) => row.id);
const row = (db: FakeSupabase, id: string) => db.table('inboxes').find((r) => r.id === id)!;

let revoked: string[];
let logs: string[];
let answer: () => Response;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const [name, value] of Object.entries(CLIENTS)) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
  revoked = [];
  logs = [];
  answer = () => new Response('');
  mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.startsWith('https://oauth2.googleapis.com/revoke?'));
    revoked.push(new URL(url).searchParams.get('token')!);
    return answer();
  });
  for (const level of ['error', 'warn'] as const) mock.method(console, level, (...args: unknown[]) => void logs.push(args.join(' ')));
});
afterEach(() => {
  mock.restoreAll();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test('Gmail, Calendar, Contacts and Drive grants are revoked and their tokens gone at once', async () => {
  const db = world();
  assert.equal((await run(db)).ok, true);
  assert.deepEqual(revoked.sort(), ['token-book-mine', 'token-cal-mine', 'token-drive-mine', 'token-own', 'token-team-private']);
  assert.deepEqual(ids(db, 'calendar_connections'), ['cal-colleague']);
  assert.deepEqual(ids(db, 'address_book_connections'), ['book-colleague']);
  assert.deepEqual(ids(db, 'cloud_storage_connections'), ['drive-colleague']);
  assert.equal(row(db, 'own').oauth_refresh_token, null);
});

test('in someone else\'s workspace only the private mailboxes the person connected are disconnected', async () => {
  const db = world();
  await run(db);
  for (const id of ['team-private', 'team-private-imap']) {
    const gone = row(db, id);
    assert.deepEqual([gone.oauth_access_token, gone.oauth_refresh_token, gone.imap_password, gone.status], [null, null, null, 'revoked'], id);
    assert.ok(gone.deleted_at, id);
  }
  for (const id of ['team-company', 'team-colleague']) {
    assert.ok(row(db, id).oauth_refresh_token, id);
    assert.equal(row(db, id).deleted_at, null, id);
  }
});

test('a grant a remaining connection shares is not revoked, but the stored token still goes', async () => {
  const db = world();
  // The company mailbox runs on the same Google account as the person's own.
  row(db, 'team-company').email_address = 'Me@Example.com';
  await run(db);
  assert.ok(!revoked.includes('token-own'));
  // Another Google project, so another grant.
  assert.ok(revoked.includes('token-cal-mine') && revoked.includes('token-drive-mine'));
  assert.equal(row(db, 'own').oauth_refresh_token, null);
  assert.ok(row(db, 'team-company').oauth_refresh_token);
});

test('clients of one Google project share a grant', async () => {
  process.env.GOOGLE_CONNECTIONS_CLIENT_ID = '100-connections.apps.example';
  const db = world();
  row(db, 'team-company').email_address = 'me@example.com';
  await run(db);
  assert.deepEqual(revoked.sort(), ['token-drive-mine', 'token-team-private']);
  assert.deepEqual(ids(db, 'address_book_connections'), ['book-colleague']);
});

test('a Google outage or an unreadable credential never blocks deletion, and no token is logged', async () => {
  const db = world();
  db.table('address_book_connections')[0].secret = encryptToken('sensitive-not-json');
  answer = () => new Response('', { status: 503 });
  assert.equal((await run(db)).ok, true);
  assert.deepEqual(ids(db, 'address_book_connections'), ['book-colleague']);
  assert.equal(logs.filter((line) => line.includes('Google revocation failed')).length, 5);
  for (const line of logs) assert.doesNotMatch(line, /sensitive|token-|https?:/);
});

test('tokens that could not be deleted stop the deletion, and a retry finishes it', async () => {
  const db = world();
  const from = db.from.bind(db);
  let broken = true;
  db.from = ((table: string) => {
    const query = from(table);
    if (!broken || table !== 'calendar_connections') return query;
    return { ...query, delete: () => (db.failOnce(table, { message: 'down' }), query.delete()) };
  }) as typeof db.from;
  const first = await run(db);
  assert.equal(first.ok, false);
  assert.equal(db.table('workspaces').find((r) => r.id === OWN)!.deleted_at, null);
  broken = false;
  assert.equal((await run(db)).ok, true);
  assert.deepEqual(ids(db, 'calendar_connections'), ['cal-colleague']);
});
