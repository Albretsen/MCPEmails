// Isolated in-memory PostgreSQL. Simulate managed extensions without any
// network access, credentials or real approvals.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { PGlite } = createRequire(resolve(process.argv[2], 'package.json'))('@electric-sql/pglite');
const db = new PGlite();
const install = readFileSync(new URL('../../supabase/migrations/20261217162000_managed_mobile_push.sql', import.meta.url), 'utf8');
const tests = readFileSync(new URL('test-push.sql', import.meta.url), 'utf8')
  .replace(/^\\set ON_ERROR_STOP on$/m, '')
  .replace('  reset role;', `
    reset role;
    declare outsider uuid := gen_random_uuid(); other_session uuid := gen_random_uuid();
    begin
      insert into auth.sessions(id,user_id) values(other_session,outsider);
      insert into public.workspace_members(user_id,workspace_id) values(outsider,ws);
      begin
        perform public.mobile_push('register',device || jsonb_build_object(
          'user',outsider,'session',other_session,'fingerprint','unrelated'));
        raise exception 'unrelated installation replaced';
      exception when serialization_failure then null; end;
      assert (select count(*)=1 from mobile_push_private.device where installation=inst and owner_id=uid);
    end;`)
  .replace('  delete from auth.sessions where id=sid;', `
    assert (select count(*) from public.calls)=2;
    assert not exists(select from public.calls where url <> 'https://staging.mcpemails.com/api/internal/mobile-push'
      or body <> '{}'::jsonb or headers::text like '%mock-secret%');
    delete from auth.sessions where id=sid;
    perform mobile_push_private.maintain();`);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema extensions; create schema vault; create schema cron; create schema net;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table public.workspace_members(user_id uuid, workspace_id uuid);
    create table public.send_approvals(id uuid primary key, workspace_id uuid, inbox_id uuid,
      revision int, status text, created_at timestamptz default now(), expires_at timestamptz);
    create table public.calls(url text, headers jsonb, body jsonb);
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    insert into vault.decrypted_secrets values('mobile_push_wake_secret',repeat('mock-secret',4));
    create function public._app_base_url() returns text language sql as $$select current_setting('test.origin', true)$$;
    create function public._functions_base_url() returns text language sql as $$select current_setting('test.endpoint', true)$$;
    create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns void language sql
      as $$insert into public.calls values($1,$2,$3)$$;
    create function extensions.hmac(text,text,text) returns bytea language sql as $$select 'digest'::bytea$$;
    set timezone='UTC'; set plpgsql.check_asserts=on;
  `);
  for (const mode of ['', "set test.origin='https://staging.mcpemails.com'"]) {
    if (mode) await db.exec(mode);
    await db.exec(install);
    assert.equal((await db.query("select to_regnamespace('mobile_push_private') as installed")).rows[0].installed, null);
  }
  await db.exec("set test.endpoint='https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1'");
  await db.exec(install);
  await db.exec(install);
  await db.exec(`do $$declare r text; begin
    foreach r in array array['anon','authenticated','service_role'] loop
      assert not has_schema_privilege(r,'mobile_push_private','usage');
      assert not has_function_privilege(r,'mobile_push_private.wake()','execute');
      assert not has_table_privilege(r,'mobile_push_private.device','select');
      assert not has_table_privilege(r,'mobile_push_private.outbox','insert');
    end loop;
  end $$`);
  await db.exec(tests);
  await db.exec("set test.origin='https://example.invalid'");
  await assert.rejects(db.query("select public.mobile_push('claim','{}')"), { code: '42501' });
  console.log('Managed install gates, access, queue, wake, lease, rotation, revocation and drift checks passed');
} finally { await db.close(); }
