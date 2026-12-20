// No database URL or connection parameters. The installation and all synthetic
// activity live inside this process and disappear on exit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { PGlite } = createRequire(resolve(process.argv[2], 'package.json'))('@electric-sql/pglite');
const db = new PGlite();
const sql = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\\set ON_ERROR_STOP on$/m, '');
const install = sql('install-push.sql');
const tests = sql('test-push.sql');
const health = async () => (await db.query(`
  select count(*)::int as queued, count(*) filter(where attempts >= 4)::int as exhausted,
    count(*) filter(where lease is not null and due < now())::int as overdue
  from mobile_push_private.outbox`)).rows[0];

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create function public._app_base_url() returns text language sql as $$select 'https://staging.mcpemails.com'$$;
    create schema auth;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table public.inboxes(id uuid primary key);
    create table public.workspace_members(user_id uuid, workspace_id uuid);
    create table public.send_approvals(id uuid primary key, workspace_id uuid, inbox_id uuid,
      revision int, status text, created_at timestamptz default now(), expires_at timestamptz);
    set timezone='UTC'; set plpgsql.check_asserts=on;
  `);
  await db.exec(install);
  await db.exec(install);
  const alerts = readFileSync(new URL('../../supabase/migrations/20261218150000_mobile_device_alerts.sql', import.meta.url), 'utf8');
  await db.exec(alerts);
  await db.exec(alerts);
  await db.exec(readFileSync(new URL('test-device-alerts.sql', import.meta.url), 'utf8'));
  console.log('Quiet hours, test throttle, rotation and isolation passed on iOS and Android profiles');
  await db.exec(tests);
  const healthy = { queued: 0, exhausted: 0, overdue: 0 };
  assert.deepEqual(await health(), healthy);
  // Keep the installed schema on rollback. Simulate an interrupted upgrade,
  // a stalled queue, then the previous worker resuming against the same API.
  await db.exec(tests.slice(0, tests.indexOf('  job:=public.mobile_push')) + `
    update mobile_push_private.outbox set attempts=4, lease=gen_random_uuid(), due=now()-interval '1 minute';
    revoke execute on function public.mobile_push(text,jsonb) from service_role;
    assert not has_function_privilege('service_role','public.mobile_push(text,jsonb)','execute');
  end $$;`);
  assert.deepEqual(await health(), { queued: 1, exhausted: 1, overdue: 1 });
  await db.exec('rollback');
  assert.deepEqual(await health(), healthy);
  await db.exec(tests);
  console.log('Passed installation, reinstallation, permissions, lease alarm, rollback and worker recovery');
} finally {
  await db.close();
}
