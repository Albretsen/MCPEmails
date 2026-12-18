import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { buildPlan, statement } from './seed.mjs';
import { decryptToken } from '../../apps/web/src/lib/crypto.ts';

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const env = {};
for (const store of ['APPLE', 'GOOGLE']) {
  env[store + '_REVIEW_USER'] = randomUUID();
  env[store + '_REVIEW_WORKSPACE'] = randomUUID();
  env[store + '_REVIEW_EMAIL'] = 'review-' + store.toLowerCase() + '-0123456789abcdef@example.com';
}
test('distinct isolated reviewers, sealed fictional examples and stable replenishment keys', () => {
  const plan = buildPlan(env);
  assert.notEqual(plan[0].inbox, plan[1].inbox);
  const check = statement(plan, false);
  for (const value of [...Object.values(env), process.env.ENCRYPTION_KEY]) assert.ok(!check.includes(value));
  assert.match(check, /if not false then raise sqlstate/);
  for (const [i, entry] of plan.entries()) {
    const next = buildPlan(env)[i];
    assert.equal(entry.inbox, next.inbox);
    assert.equal(entry.rows.length, 3);
    for (const row of entry.rows) {
      assert.equal(row.tag, next.rows[row.slot].tag);
      assert.notEqual(row.payload.data, next.rows[row.slot].payload.data);
      const payload = JSON.parse(decryptToken(row.payload.data));
      assert.equal(payload.inbox_id, entry.inbox);
      assert.match(payload.to[0], /@example\.invalid$/);
      assert.equal(payload.attachments.length, row.slot === 1 ? 1 : 0);
    }
  }
  assert.throws(() => buildPlan({ ...env, GOOGLE_REVIEW_USER: env.APPLE_REVIEW_USER }));
  assert.throws(() => buildPlan({ ...env, APPLE_REVIEW_EMAIL: 'ordinary@example.com' }));
});

// Optional disposable PostgreSQL engine. No connection string or network.
test('check rolls back, apply is atomic, rerun replenishes only consumed drafts', {
  skip: !process.env.REVIEW_PGLITE_MODULE,
}, async () => {
  const { PGlite } = await import(process.env.REVIEW_PGLITE_MODULE);
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create role anon;
      create role authenticated;
      create role service_role;
      create table oauth_states(workspace_id uuid,user_id uuid);
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz default now(),
        deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean, raw_app_meta_data jsonb);
      create table users(id uuid, email text, deleted_at timestamptz);
      create table workspaces(id uuid, owner_id uuid, deleted_at timestamptz, plan text default 'free', stripe_customer_id text);
      create table workspace_members(workspace_id uuid, user_id uuid, role text default 'owner');
      create table user_billing(user_id uuid,plan text,stripe_customer_id text,stripe_subscription_id text);
      create table workspace_invites(workspace_id uuid);
      create table api_keys(id uuid primary key,workspace_id uuid,created_by uuid,name text,key_prefix text,
        key_hash text unique, scopes text[],inbox_ids uuid[],deleted_at timestamptz,expires_at timestamptz,kind text);
      create table scheduled_sends(workspace_id uuid);
      create table inboxes(id uuid primary key,workspace_id uuid,owner_user_id uuid,visibility text,email_address text,display_name text,
          provider text,service text,status text,send_review_mode text,send_approval_required boolean,signature_enabled boolean,
          smtp_host text,smtp_port int,smtp_security text,smtp_tls boolean,imap_password text,deleted_at timestamptz,parked_at timestamptz,
          imap_host text, imap_port int, imap_username text, oauth_access_token text,oauth_refresh_token text);
      create table send_approvals(api_key_id uuid,dispatch_scheduled_send_id uuid,workspace_id uuid,inbox_id uuid,requested_by uuid,operation text,status text,
          payload jsonb,payload_encrypted boolean,summary jsonb,dedupe_key text,created_at timestamptz,expires_at timestamptz,decided_by uuid,decided_at timestamptz,
          request_notice_at timestamptz,reminder_notice_at timestamptz,queued_notice_at timestamptz,failed_notice_at timestamptz);

    `);
    await db.exec(readFileSync(new URL('../../supabase/migrations/20261218103000_store_review_transport.sql', import.meta.url), 'utf8'));
    const plan = buildPlan(env);
    const counts = async () => (await db.query(`select (select count(*)::int from inboxes) boxes,
      count(*)::int total, count(*) filter(where status='pending')::int pending from send_approvals`)).rows[0];
    for (const entry of plan) {
      await db.query('insert into auth.users(id,email) values ($1,$2)', [entry.user, env[entry.store.toUpperCase() + '_REVIEW_EMAIL']]);
      await db.query('insert into workspaces(id,owner_id) values ($1,$2)', [entry.workspace,entry.user]);
      await db.query('insert into workspace_members(workspace_id,user_id) values ($1,$2)', [entry.workspace,entry.user]);
    }
    await db.exec('insert into users(id,email) select id,email from auth.users');
    await db.exec(statement(plan, false));
    assert.deepEqual(await counts(), { boxes: 0, total: 0, pending: 0 });
    const bad = structuredClone(plan);
    bad[1].email = 'wrong';
    await assert.rejects(db.exec(statement(bad, true)), /REVIEW_GUARD_OWNER/);
    assert.deepEqual(await counts(), { boxes: 0, total: 0, pending: 0 });
    await db.exec(statement(plan, true));
    await db.exec(statement(buildPlan(env), true));
    assert.deepEqual(await counts(), { boxes: 2, total: 6, pending: 4 });
    // Reproduce the original keyless seed with one already failed approval.
    await db.exec('update send_approvals set api_key_id=null; delete from api_keys');
    await db.query("update send_approvals set status='approved', decided_at=now() where dedupe_key=$1", [plan[0].rows[0].tag]);
    await db.exec(statement(buildPlan(env), true));
    assert.deepEqual(await counts(), { boxes: 2, total: 7, pending: 4 });
    const eligible = await db.query(`select count(*)::int n from send_approvals a join api_keys k on k.id=a.api_key_id
      and k.workspace_id=a.workspace_id and k.created_by=a.requested_by and k.inbox_ids=array[a.inbox_id]
      and k.scopes=array['send:email'] and k.deleted_at is null where a.status='pending' and a.operation='email_send'`);
    assert.equal(eligible.rows[0].n, 4);
    assert.equal((await db.query("select * from send_approvals where status='approved' and api_key_id is null")).rows.length, 1);
    assert.equal((await db.query('select * from scheduled_sends')).rows.length, 0);
    await db.exec('update api_keys set deleted_at=now()');
    await assert.rejects(db.exec(statement(buildPlan(env), true)), /REVIEW_GUARD_ORIGIN_KEY/);
  } finally {
    await db.close();
  }
});
