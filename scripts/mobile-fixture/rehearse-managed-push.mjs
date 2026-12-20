// Isolated in-memory PostgreSQL. Simulate managed extensions without any
// network access, credentials or real approvals.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { PGlite } = createRequire(resolve(process.argv[2], 'package.json'))('@electric-sql/pglite');
const db = new PGlite();
const mode = process.argv[3] ?? 'staging';
assert.ok(['production', 'staging'].includes(mode));
const production = mode === 'production';
const origin = production ? 'https://mcpemails.com' : 'https://staging.mcpemails.com';
const endpoint = production ? 'https://swvaxorwumispmjaaszb.supabase.co/functions/v1'
  : 'https://wwsstwvvkjfqmuuasecu.supabase.co/functions/v1';
const migration = name => readFileSync(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8');
const install = production
  ? migration('20261217203000_production_mobile_push.sql') + migration('20261217203100_production_mobile_browser_handoff.sql')
  : migration('20261217162000_managed_mobile_push.sql');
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
  .replace('  delete from auth.sessions where id=sid;', () => `
    assert (select count(*) from public.calls)=2;
    assert not exists(select from public.calls where url <> '${origin}/api/internal/mobile-push'
      or body <> '{}'::jsonb or headers::text like '%mock-secret%' or headers::text like '%' || repeat('a',64) || '%'
      or (headers->>'x-mobile-time' ~ '^[0-9]{10}$') is not true
      or headers->>'x-mobile-signature' is distinct from encode('digest'::bytea,'hex'));
    delete from auth.sessions where id=sid;
    perform mobile_push_private.maintain();`);
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema extensions; create schema vault; create schema cron; create schema net;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table public.inboxes(id uuid primary key);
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
    create function extensions.hmac(text,text,text) returns bytea language sql as $$select case when $1 ~ '^mobile-push:[0-9]{10}$'
        and $2 = (select decrypted_secret from vault.decrypted_secrets where name='mobile_push_wake_secret')
        and $3 = 'sha256' then 'digest'::bytea end$$;
    set timezone='UTC'; set plpgsql.check_asserts=on;
  `);
  async function skipped() {
    await db.exec(install);
    for (const schema of ['mobile_push_private', 'mobile_browser_private']) {
      assert.equal((await db.query('select to_regnamespace($1) as installed', [schema])).rows[0].installed, null);
    }
  }
  await skipped();
  await db.exec(`set test.origin='${origin}'`);
  await skipped();
  await db.exec(`set test.endpoint='${endpoint}'`);
  if (production) {
    await db.exec("update vault.decrypted_secrets set decrypted_secret=repeat('a',64)");
    await skipped(); // pins and secret alone cannot enable either feature
    await db.exec("insert into vault.decrypted_secrets values ('mobile_production_push','enabled');" +
      "update vault.decrypted_secrets set decrypted_secret='bad' where name='mobile_push_wake_secret'");
    await skipped();
    await db.exec("update vault.decrypted_secrets set decrypted_secret=repeat('a',64) where name='mobile_push_wake_secret';" +
      "insert into vault.decrypted_secrets values ('mobile_production_handoff','enabled');" +
      "set test.origin='https://staging.mcpemails.com'");
    await skipped();
    await db.exec(`set test.origin='${origin}'; set test.endpoint='https://example.invalid'`);
    await skipped();
    await db.exec(`set test.endpoint='${endpoint}'`);
  }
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
  const alerts = readFileSync(new URL('../../supabase/migrations/20261218150000_mobile_device_alerts.sql', import.meta.url), 'utf8');
  await db.exec(alerts);
  await db.exec(alerts);
  await db.exec(readFileSync(new URL('test-device-alerts.sql', import.meta.url), 'utf8'));
  console.log('Quiet hours, test throttle, rotation and isolation passed on iOS and Android profiles');
  await db.exec(tests);
  if (production) {
    await db.exec(readFileSync(new URL('test-production-mobile.sql', import.meta.url), 'utf8'));
    await db.exec("delete from vault.decrypted_secrets where name='mobile_production_push'");
    await assert.rejects(db.query("select public.mobile_push('claim','{}')"), { code: '42501' });
    await db.exec("insert into vault.decrypted_secrets values ('mobile_production_push','enabled')");
    await db.exec(tests);
    console.log('Production handoff, rollback and re-enable checks passed');
  }
  await db.exec("set test.origin='https://example.invalid'");
  await assert.rejects(db.query("select public.mobile_push('claim','{}')"), { code: '42501' });
  console.log('Managed install gates, access, queue, wake, lease, rotation, revocation and drift checks passed');
} finally { await db.close(); }
