import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

let loggedIn = true, active = true, permitted = true;
const calls = [];
const origin = 'https://staging.mcpemails.com';
const user = { id: 'operator', email: 'operator@example.invalid', email_confirmed_at: '2026-01-01' };
mock.module('next/navigation', { namedExports: {
  notFound() { throw Error('hidden'); }, redirect(path) { throw Error(path); },
} });
mock.module('next/headers', { namedExports: {
  headers: async () => new Headers({ host: 'staging.mcpemails.com',
    'x-forwarded-host': 'staging.mcpemails.com', 'x-forwarded-proto': 'https' }),
} });
mock.module('@/lib/supabase/server', { namedExports: { createClient: async () => ({
  auth: {
    getUser: async () => ({ data: { user: loggedIn ? user : null } }),
    getClaims: async () => ({ data: { claims: { sub: user.id, role: 'authenticated', session_id: 'current' } } }),
  },
  rpc: async () => ({ data: [{ id: active ? 'current' : 'other' }] }),
}) } });
mock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({
  rpc: async (name, args) => { calls.push([name, args]); return { data: { allowed: permitted } }; },
}) } });
const { panelOperator, runPanel } = await import('./panel.ts');

test('gate panel access independently of admin status and bind the operator to an active staging session', async () => {
  Object.assign(process.env, { APP_ENV: 'staging', NEXT_PUBLIC_APP_ENV: 'staging', EU_DIRECT_STAGING: '1',
    NEXT_PUBLIC_APP_URL: origin, NEXT_PUBLIC_SUPABASE_URL: origin, SUPABASE_URL: 'http://backend:8080',
    EMAIL_RECIPIENT_ALLOWLIST: user.email, ADMIN_EMAILS: user.email });
  for (const key of ['VERCEL', 'VERCEL_REGION', 'VERCEL_ENV', 'EU_SELF_HOSTED']) delete process.env[key];
  loggedIn = false;
  await assert.rejects(panelOperator(true), /login.*test-account/);
  await assert.rejects(panelOperator(), /hidden/);
  loggedIn = true;
  active = false;
  await assert.rejects(panelOperator(), /hidden/);
  assert.equal(calls.length, 0);
  active = true;
  permitted = false;
  await assert.rejects(panelOperator(), /hidden/);
  permitted = true;
  process.env.ADMIN_EMAILS = '';
  assert.equal(await panelOperator(), user.id);
  assert.deepEqual(calls.at(-1), ['mobile_fixture_panel', {p_operator:user.id,p_operation:'access',p_data:{}}]);
  process.env.APP_ENV = 'production';
  await assert.rejects(panelOperator(), /hidden/);
  await assert.rejects(runPanel(user.id, 'reset', {}), /unavailable/);
  assert.equal(calls.length, 2);
});
