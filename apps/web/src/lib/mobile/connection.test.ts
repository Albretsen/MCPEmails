import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { OUTLOOK_NO_MAILBOX_REASON } from '@/lib/email-providers/outlook-oauth';
import { isProviderSideBreak } from '@/lib/retention/inbox-alert';
import type { MobileContext } from './auth';
import { snapshot } from './snapshot';
import { isAppData } from './released/build-11/contract';

process.env.ENCRYPTION_KEY = '36'.repeat(32);
const id = (n: number) => n + '1111111-aaaa-4111-8111-aaaaaaaaaaaa';
const [userId, workspaceId] = [id(1), id(2)];
const refused = "The mail server refused this mailbox's password. Reconnect this inbox to restore access. (Checked 2026-12-20T10:00:00.000Z)";
type Row = Record<string, unknown>;

function box(n: number, change: Row = {}) {
  return { id: id(n), email_address: `box-${n}@example.org`, display_name: null, provider: 'imap', status: 'active', last_error: null,
    visibility: 'private', owner_user_id: userId, send_review_mode: 'dashboard', send_approval_required: true, updated_at: '2026-12-20T10:00:00+00:00', ...change };
}
// Only the filters these reads depend on. Every other builder call is a no-op.
function context(inboxes: Row[], tables: Record<string, Row[]> = {}, failing: string[] = [], role = 'owner') {
  const data: Record<string, Row[]> = { inboxes, users: [{ display_name: 'A' }], workspaces: [{ display_name: 'W', chat_send_confirm_enabled: false }], ...tables };
  const reads: string[] = [];
  const db = { from(table: string) {
    reads.push(table);
    let rows = data[table] ?? [];
    let one = false;
    const query: Record<string, unknown> = {
      then(resolve: (v: unknown) => unknown) {
        return Promise.resolve(failing.includes(table) ? { data: null, count: null, error: {} }
          : { data: one ? rows[0] ?? null : rows, count: rows.length, error: null }).then(resolve);
      },
    };
    for (const m of ['select', 'is', 'or', 'order', 'limit', 'gte', 'gt', 'lt', 'lte', 'not', 'neq', 'range']) query[m] = () => query;
    query.eq = (k: string, v: unknown) => { if (k === 'status') rows = rows.filter(r => r.status === v); return query; };
    query.in = (k: string, v: unknown[]) => { if (k in (rows[0] ?? {})) rows = rows.filter(r => v.includes(r[k])); return query; };
    query.single = query.maybeSingle = () => { one = true; return query; };
    return query;
  } };
  return { ctx: { db, userId, workspaceId, email: 'a@example.org', role, fixture: false, language: 'en',
    inboxIds: inboxes.map(row => row.id) } as unknown as MobileContext, reads };
}

test('Attention uses the web definition of broken', async () => {
  const { ctx } = context([box(3), box(4, { last_error: refused }), box(5, { status: 'error', last_error: 'revoked' }), box(6, { status: 'pending' }),
    box(7, { status: 'error', provider: 'outlook', last_error: OUTLOOK_NO_MAILBOX_REASON }), box(8, { last_error: 'timeout' })]);
  const result = await snapshot(ctx);
  assert.deepEqual(result.attention.map(item => [item.id, item.subject]).sort(),
    [[id(4), 'Mailbox disconnected'], [id(5), 'Mailbox disconnected'], [id(7), 'Mailbox unavailable']]);
  assert.deepEqual(result.mailboxes.map(m => m.status), ['active', 'error', 'error', 'pending', 'error', 'active']);
  assert.deepEqual(result.mailboxes.map(m => 'connection' in m), [false, true, true, false, true, false]);
  assert.ok(!JSON.stringify(result).includes('refused') && !JSON.stringify(result).includes('revoked'), 'provider text stays on the server');
  assert.ok(isAppData(JSON.parse(JSON.stringify(result))), 'build 11 accepts the answer');
});

test('a broken mailbox says what is on hold, only for that mailbox', async () => {
  const rule = (inbox: number, change: Row = {}) => ({ inbox_id: id(inbox), enabled: true, paused_until: null, disabled_reason: null, ...change });
  const off = (code: string) => ({ enabled: false, disabled_reason: `Automatically disabled after 5 consecutive failed runs. Last error: ${code}. Fix the cause and re-enable.` });
  const { ctx } = context([box(3), box(4, { last_error: refused })], { triage_rules: [
    rule(4), rule(3), rule(4, { paused_until: '2099-01-01T00:00:00Z' }), rule(4, off('inbox_unavailable')), rule(4, off('key_revoked')),
    rule(4, { enabled: false, disabled_reason: 'Disabled by request.' }),
  ] });
  const [healthy, broken] = (await snapshot(ctx)).mailboxes;
  assert.ok(!('connection' in healthy));
  assert.deepEqual('connection' in broken && broken.connection,
    { state: 'reconnect_required', canReconnect: true, scheduled: 0, automations: 1, stopped: 1, held: 0 });
});

test('a failed count is left out, and a healthy account reads nothing extra', async () => {
  const failing = context([box(4, { status: 'error', last_error: 'x' })], {}, ['triage_rules'], 'viewer');
  const [broken] = (await snapshot(failing.ctx)).mailboxes;
  assert.ok('connection' in broken && broken.connection?.automations === undefined && broken.connection?.canReconnect === false);
  const healthy = context([box(3)]);
  await snapshot(healthy.ctx);
  assert.ok(!healthy.reads.includes('triage_rules'));
});

test('the phone notice and the emails agree on what a break is', () => {
  const sql = readFileSync(new URL('../../../../../supabase/migrations/20261223110000_connection_notices.sql', import.meta.url), 'utf8');
  const body = sql.slice(sql.indexOf('FUNCTION public.connection_refused'));
  const marker = new RegExp(/p_error ~ '([^\n]+)'\n/.exec(body)![1].replaceAll("''", "'"));
  const prefixes = [...body.matchAll(/NOT LIKE '([^%]+)%'/g)].map(m => m[1]);
  assert.equal(prefixes.length, 2);
  const inSql = (status: string, error: string | null) => !!error && (status === 'active' ? marker.test(error)
    : status === 'error' && !!error.trim() && !prefixes.some(p => error.startsWith(p)));
  for (const [status, error] of [['active', refused], ['active', 'timeout'], ['active', null], ['error', 'revoked'], ['error', null], ['error', ' '],
    ['error', OUTLOOK_NO_MAILBOX_REASON], ['error', 'Microsoft accepted the sign-in but refused access to this mailbox. x'], ['pending', 'x']] as const)
    assert.equal(inSql(status, error), isProviderSideBreak({ provider: 'outlook', inboxStatus: status, lastError: error }), `${status}: ${error}`);
});
