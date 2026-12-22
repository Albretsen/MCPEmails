import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
const nodeMock = mock as unknown as { module: (name: string, options: { namedExports: Row }) => void };
const id = (n: number) => String(n).padStart(8, '0') + '-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const [user, workspace, other, box, hidden, key, reader, rule] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();

let tables: Record<string, Row[]>;
let ctx: Row;
let selects: string[];
let failing: string | null;
let beforeWrite: (() => void) | null;
let covered: Row;
// The database's own function, tested in supabase/tests/triage_runs_with_results.sql.
const rpc = async (name: string, args: Row) => {
  if (name === 'no_approval_workspace_coverage') return covered;
  assert.equal(name, 'triage_runs_with_results');
  if (failing === name) return { data: null, error: { message: 'private' } };
  const handled = (r: Row) => r.succeeded + r.queued + r.failed > 0;
  return { error: null, data: args.p_rule_ids.flatMap((ruleId: string) => tables.triage_runs
    .filter(r => r.rule_id === ruleId && r.status !== 'skipped' && (handled(r) || (!args.p_found && r.error_code)) &&
      (!args.p_before || r.started_at < args.p_before))
    .sort((a, b) => a.started_at < b.started_at ? 1 : -1).slice(0, args.p_limit)
    .map(r => ({ ...r, action: tables.triage_run_items.find(i => i.run_id === r.id && i.detail.action)?.detail.action ?? null }))) };
};

// Just enough of PostgREST.
function query(table: string) {
  const where: ((row: Row) => boolean)[] = [];
  let patch: Row | null = null, one = false, limit = Infinity, range = [0, Infinity], embeds = false;
  let order: [string, boolean] | null = null;
  const run = () => {
    if (failing === table) return { data: null, error: { message: 'private' } };
    if (patch) beforeWrite?.();
    let rows = (tables[table] ?? []).filter(row => where.every(check => check(row)));
    if (patch) for (const row of rows) Object.assign(row, patch);
    if (order) { const [column, up] = order; rows = [...rows].sort((a, b) => (a[column] < b[column] ? -1 : 1) * (up ? 1 : -1)); }
    rows = rows.slice(range[0], range[1] + 1).slice(0, limit);
    if (embeds) rows = rows.map(row => {
      const runs = tables.triage_runs.filter(r => r.rule_id === row.id).sort((a, b) => a.started_at < b.started_at ? 1 : -1);
      return { ...row, inboxes: tables.inboxes.find(b => b.id === row.inbox_id) ?? null, last: runs.slice(0, 1) };
    });
    return { data: one ? rows[0] ?? null : rows, error: null };
  };
  const q: any = {
    select(columns: string) { selects.push(table); embeds = columns.includes('last:'); return q; },
    update(row: Row) { patch = row; return q; },
    eq(c: string, v: unknown) { where.push(r => r[c] === v); return q; },
    neq(c: string, v: unknown) { where.push(r => r[c] !== v); return q; },
    is(c: string, v: unknown) { where.push(r => (r[c] ?? null) === v); return q; },
    in(c: string, v: unknown[]) { where.push(r => v.includes(c.includes('->>') ? r.payload?.approval_id : r[c])); return q; },
    lt(c: string, v: string) { where.push(r => r[c] < v); return q; },
    not(c: string) { where.push(r => r[c] != null); return q; },
    or() { where.push(r => !r.expires_at || Date.parse(r.expires_at) > Date.now()); return q; },
    order(c: string, options?: Row) { if (!options?.referencedTable && !order) order = [c, options?.ascending !== false]; return q; },
    limit(n: number, options?: Row) { if (!options) limit = n; return q; },
    range(a: number, b: number) { range = [a, b]; return q; },
    overrideTypes: () => q,
    maybeSingle() { one = true; return q; },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return q;
}
class MobileError extends Error { status: number; constructor(status: number) { super(); this.status = status; } }
let denied: number | null;
nodeMock.module('@/lib/mobile/auth', { namedExports: { MobileError, mobileContext: async () => {
  if (denied) throw new MobileError(denied);
  return ctx;
} } });
const routes = {
  list: await import('./route.ts') as any, one: await import('./[id]/route.ts') as any,
  runs: await import('./[id]/runs/route.ts') as any, run: await import('./[id]/runs/[runId]/route.ts') as any,
};
const url = 'https://staging.mcpemails.com/api/mobile/automations';
const get = async (name: 'list' | 'one' | 'runs' | 'run', params: Row = { id: rule }, search = '') => {
  const response = await routes[name].GET(new Request(url + search), { params: Promise.resolve(params) });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-mcpemails-mobile'), 'settings-v1');
  return { status: response.status, body: await response.json() };
};
const patch = async (body: unknown, target = rule) => {
  const response = await routes.one.PATCH(new Request(url, { method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body) }), { params: Promise.resolve({ id: target }) });
  return { status: response.status, body: await response.json() };
};
const version = async () => (await get('list')).body.automations[0]?.version ?? 'none';
const turn = async (enabled: boolean, target = rule) =>
  patch(enabled ? { enabled, workspaceId: workspace, version: await version() } : { enabled, workspaceId: workspace }, target);
const run = (n: number, change: Row = {}) => ({ id: id(100 + n), rule_id: rule, workspace_id: workspace, status: 'completed', started_at: ago(n),
  completed_at: ago(n), matched: 0, succeeded: 0, queued: 0, failed: 0, error_code: null, ...change });
const row = (change: Row = {}) => ({ id: rule, workspace_id: workspace, inbox_id: box, api_key_id: key, name: 'Newsletters', enabled: true,
  filter: { from: 'news@example.org', unread: true }, action: { type: 'move', folder: 'Reading' }, interval_minutes: 60,
  include_past_mail: false, active_from: ago(9000), next_run_at: ago(-30), last_run_at: ago(30), running_since: null,
  consecutive_failures: 0, disabled_reason: null, paused_reason: null, paused_until: null, deleted_at: null, created_at: ago(9000), updated_at: ago(9000), ...change });
const stopped = 'Automatically disabled after 5 consecutive failed runs. Last error: inbox_unavailable. Fix the cause and re-enable.';

beforeEach(() => {
  ctx = { db: { from: query, rpc }, userId: user, workspaceId: workspace, role: 'owner',
    fixture: false, email: 'a@example.org', inboxIds: [box] };
  covered = { data: [], error: null };
  selects = []; failing = null; beforeWrite = null; denied = null;
  tables = {
    inboxes: [{ id: box, email_address: 'box@example.org', display_name: null, provider: 'imap', status: 'active', last_error: null,
      visibility: 'company', owner_user_id: user, parked_at: null, workspace_id: workspace }],
    api_keys: [{ id: key, workspace_id: workspace, scopes: ['manage:folders', 'send:email'] }, { id: reader, workspace_id: workspace, scopes: ['read:email'] }],
    triage_rules: [row()], triage_runs: [], triage_run_items: [], send_approvals: [], scheduled_sends: [],
  };
});

test('a row reports the latest check that found mail, in one read of rules', async () => {
  tables.triage_runs = [run(5, { status: 'skipped' }), run(65, { status: 'skipped' }), run(125, { succeeded: 6, matched: 6 }), run(185, { succeeded: 2 })];
  tables.triage_rules.push(row({ id: id(9), name: 'Quiet', created_at: ago(1) }));
  const { status, body } = await get('list');
  assert.equal(status, 200);
  assert.deepEqual([body.user, body.workspaceId, body.canManage], [{ id: user }, workspace, true]);
  const [quiet, found] = body.automations;
  assert.equal(quiet.result, null);
  assert.equal(found.result.done, 6);
  assert.equal(found.lastCheckAt, tables.triage_runs[0].started_at);
  assert.equal(selects.filter(name => name === 'triage_rules').length, 1);
  assert.equal(selects.filter(name => name === 'triage_runs').length, 0);
});

test('more automations than one page are all returned once, up to the web list limit', async () => {
  tables.triage_rules = Array.from({ length: 230 }, (_, n) => row({ id: id(1000 + n), created_at: ago(n) }));
  const { body } = await get('list');
  assert.equal(new Set(body.automations.map((r: Row) => r.id)).size, 200);
});

test('every state is told apart', async () => {
  const state = async (change: Row, runs: Row[] = [], mailbox: Row = {}) => {
    tables.triage_rules = [row(change)];
    tables.triage_runs = runs;
    tables.inboxes = [{ ...tables.inboxes[0], status: 'active', parked_at: null, last_error: null, ...mailbox }];
    return (await get('list')).body.automations[0];
  };
  const pick = (r: Row) => [r.state, r.failing, r.cause, r.mailbox.state, r.paused?.reason ?? null];
  assert.deepEqual(pick(await state({})), ['on', false, null, 'ok', null]);
  assert.deepEqual(pick(await state({ enabled: false })), ['off', false, null, 'ok', null]);
  assert.deepEqual(pick(await state({ enabled: false, disabled_reason: 'Disabled by request.' })), ['off', false, null, 'ok', null]);
  const failed = run(5, { status: 'failed', error_code: 'inbox_unavailable', error_detail: 'private server text' });
  const auto = await state({ enabled: false, consecutive_failures: 5, disabled_reason: stopped }, [failed], { status: 'error' });
  assert.deepEqual(pick(auto), ['stopped', false, 'mailbox', 'reconnect_required', null]);
  assert.equal(auto.stoppedAt, failed.started_at);
  assert.ok(!JSON.stringify(auto).includes('private'));
  assert.deepEqual(pick(await state({ consecutive_failures: 2 }, [run(5, { status: 'failed', error_code: 'brand_new_code' })])),
    ['on', true, 'unknown', 'ok', null]);
  const plan = await state({ paused_reason: 'plan_limit', paused_until: ago(-600) });
  assert.deepEqual(pick(plan), ['on', false, null, 'ok', 'plan']);
  assert.equal(plan.nextCheckAt, null);
  assert.deepEqual(pick(await state({ paused_reason: 'plan_limit', paused_until: ago(600) })), ['on', false, null, 'ok', null]);
  const parked = await state({ paused_reason: 'inbox_parked', paused_until: 'infinity' }, [], { parked_at: ago(1) });
  assert.deepEqual([pick(parked), parked.paused.until], [['on', false, null, 'parked', 'parked'], null]);
  assert.equal((await state({ active_from: null })).catchUp, 'new');
  assert.equal((await state({ include_past_mail: true })).catchUp, 'all');
  assert.equal((await state({})).catchUp, 'missed');
});

test('waiting forwards are counted per automation, and expired or parked ones are not', async () => {
  const held = (n: number, change = {}) => ({ id: id(n), workspace_id: workspace, triage_rule_id: rule, status: 'pending', expires_at: null, ...change });
  tables.send_approvals = [...Array.from({ length: 1001 }, (_, n) => held(5000 + n)), held(1, { expires_at: ago(5) }),
    held(2, { status: 'approved' }), held(3, { triage_rule_id: null }), held(4, { workspace_id: other })];
  assert.equal((await get('list')).body.automations[0].waiting, 1001);
  tables.inboxes[0].parked_at = ago(1);
  assert.equal((await get('list')).body.automations[0].waiting, 0);
});

test('another workspace, a private inbox, a deleted automation and a bad id are all simply gone', async () => {
  for (const change of [{ workspace_id: other }, { inbox_id: hidden }, { deleted_at: ago(1) }]) {
    tables.triage_rules = [row({ enabled: false, ...change })];
    tables.inboxes.push({ ...tables.inboxes[0], id: hidden, email_address: 'hidden@example.org' });
    tables.triage_runs = [run(5, { succeeded: 1 })];
    assert.deepEqual((await get('list')).body.automations, []);
    const one = await get('one');
    assert.deepEqual([one.status, one.body.automation, one.body.runs], [200, null, []]);
    assert.deepEqual((await get('runs')).body.runs, []);
    assert.equal((await get('run', { id: rule, runId: id(105) })).body.run, null);
    const answer = await turn(true);
    assert.deepEqual([answer.status, answer.body.outcome, answer.body.automation], [200, 'gone', null]);
    assert.equal(tables.triage_rules[0].enabled, false);
    assert.ok(!JSON.stringify(answer.body).includes('hidden'));
  }
  assert.equal((await turn(true, 'x,or(id.neq.1)')).body.outcome, 'gone');
  // A run of another automation cannot be read through this one.
  tables.triage_rules = [row()];
  tables.triage_runs = [run(5, { rule_id: id(9) })];
  assert.equal((await get('run', { id: rule, runId: id(105) })).body.run, null);
});

test('only owners and admins can change one, and everyone else reads it', async () => {
  for (const role of ['member', 'viewer']) {
    ctx.role = role;
    assert.equal((await turn(false)).status, 403);
    assert.equal(tables.triage_rules[0].enabled, true);
    const { status, body } = await get('one');
    assert.deepEqual([status, body.canManage, body.automation.name], [200, false, 'Newsletters']);
  }
  ctx.role = 'admin';
  assert.equal((await turn(false)).body.outcome, 'saved');
});

test('turning on does what the web does: next run now, failures and reason cleared', async () => {
  tables.triage_rules = [row({ enabled: false, consecutive_failures: 5, disabled_reason: stopped, next_run_at: null })];
  const { body } = await turn(true);
  assert.deepEqual([body.outcome, body.automation.state], ['saved', 'on']);
  const saved = tables.triage_rules[0];
  assert.deepEqual([saved.enabled, saved.consecutive_failures, saved.disabled_reason], [true, 0, null]);
  assert.ok(Math.abs(Date.parse(saved.next_run_at) - Date.now()) < 5000);
  await turn(false);
  assert.deepEqual([saved.enabled, saved.next_run_at, saved.active_from !== null], [false, null, true]);
});

test('a key or inbox that cannot run it, and a run in progress, refuse without writing', async () => {
  const refused = async (change: Row, provider = 'imap') => {
    tables.triage_rules = [row({ enabled: false, ...change })];
    tables.inboxes[0].provider = provider;
    const { body } = await turn(true);
    assert.equal(tables.triage_rules[0].enabled, false);
    return body.outcome;
  };
  assert.equal(await refused({ api_key_id: reader }), 'key_missing_scope');
  assert.equal(await refused({ action: { type: 'label', label: 'not an atom (' } }), 'invalid');
  assert.equal(await refused({ running_since: ago(1) }), 'running');
  // Pausing is never held up by a run in progress.
  tables.triage_rules = [row({ running_since: ago(1) })];
  assert.equal((await turn(false)).body.outcome, 'saved');
});

test('a change made elsewhere in between is never overwritten, and the answer is the stored state', async () => {
  tables.triage_rules = [row({ enabled: false })];
  beforeWrite = () => Object.assign(tables.triage_rules[0], { action: { type: 'forward', to: ['x@example.org'] }, updated_at: ago(0) });
  const swapped = await turn(true);
  assert.deepEqual([swapped.body.outcome, swapped.body.automation.state], ['changed', 'off']);
  tables.triage_rules = [row()];
  beforeWrite = () => Object.assign(tables.triage_rules[0], { enabled: false, disabled_reason: stopped });
  const same = await turn(false);
  assert.deepEqual([same.body.outcome, same.body.automation.state], ['saved', 'stopped']);
  beforeWrite = () => assert.fail('An automation already in that state is not written again');
  assert.equal((await turn(false)).body.outcome, 'saved');
});

test('an automation edited since the phone loaded it is shown again, not turned on', async () => {
  const edits: Row[] = [{ filter: { subject: 'x' } }, { action: { type: 'move', folder: 'Other' } }, { action: { type: 'forward', to: ['x@example.org'] } },
    { inbox_id: hidden }, { api_key_id: reader }, { include_past_mail: true }];
  ctx.inboxIds = [box, hidden];
  tables.inboxes.push({ ...tables.inboxes[0], id: hidden });
  for (const edit of edits) {
    tables.triage_rules = [row({ enabled: false })];
    const shown = await version();
    Object.assign(tables.triage_rules[0], edit);
    const { body } = await patch({ enabled: true, workspaceId: workspace, version: shown });
    assert.deepEqual([body.outcome, tables.triage_rules[0].enabled], ['changed', false], JSON.stringify(edit));
    assert.equal(body.automation.version, await version());
    assert.notEqual(body.automation.version, shown);
  }
  // A new name, or another run, is not a different automation.
  tables.triage_rules = [row({ enabled: false })];
  const shown = await version();
  Object.assign(tables.triage_rules[0], { name: 'Renamed', last_run_at: ago(1), updated_at: ago(1) });
  assert.equal((await patch({ enabled: true, workspaceId: workspace, version: shown })).body.outcome, 'saved');
  // Turning off is never held up by an edit.
  Object.assign(tables.triage_rules[0], { filter: { subject: 'x' } });
  assert.equal((await turn(false)).body.outcome, 'saved');
});

test('the list says where a forward goes, and losing the approval step in between stops it', async () => {
  tables.triage_rules = [row({ enabled: false, action: { type: 'forward', to: ['books@example.org'] } })];
  const listed = async () => (await get('list')).body.automations[0];
  const before = await listed();
  assert.deepEqual([before.targets, before.withoutApproval], [['books@example.org'], false]);
  covered = { data: [{ triage_rule_id: rule, runs_without_approval: true }], error: null };
  const refused = await patch({ enabled: true, workspaceId: workspace, version: before.version });
  assert.deepEqual([refused.body.outcome, refused.body.automation.withoutApproval, tables.triage_rules[0].enabled], ['changed', true, false]);
  assert.equal((await turn(true)).body.outcome, 'saved');
  covered = { data: null, error: { message: 'x' } };
  assert.equal((await listed()).withoutApproval, null);
});

test('a run keeps what it did after the automation is changed, and says nothing it does not know', async () => {
  tables.triage_runs = [run(5, { succeeded: 3 }), run(65, { succeeded: 2 }), run(125, { status: 'failed', error_code: 'search_failed' })];
  tables.triage_run_items = [{ id: id(201), run_id: id(105), rule_id: rule, outcome: 'applied', detail: { action: 'label' }, created_at: ago(5) },
    { id: id(202), run_id: id(105), rule_id: rule, outcome: 'failed', detail: { error_code: 'x' }, created_at: ago(5) },
    { id: id(203), run_id: id(165), rule_id: rule, outcome: 'applied', detail: {}, created_at: ago(65) }];
  const { automation, runs } = (await get('one')).body;
  assert.deepEqual([automation.action, automation.result.action], ['move', 'label']);
  assert.deepEqual(runs.map((r: Row) => r.action), ['label', null, null]);
  const one = (await get('run', { id: rule, runId: id(105) })).body;
  assert.deepEqual([one.run.action, one.items.map((i: Row) => i.action)], ['label', ['label', null]]);
  assert.equal((await get('run', { id: rule, runId: id(165) })).body.run.action, null);
});

test('a malformed or wrong-workspace change is refused', async () => {
  assert.equal((await patch({ enabled: false, workspaceId: other })).status, 409);
  for (const body of [{ enabled: 'false', workspaceId: workspace }, { enabled: false }, [], null, { enabled: false, workspaceId: workspace, name: 'x' },
    { enabled: true, workspaceId: workspace }, { enabled: true, workspaceId: workspace, version: 1 }])
    assert.equal((await patch(body)).status, 400);
  assert.equal(tables.triage_rules[0].enabled, true);
});

test('history leaves out checks that found nothing and pages without gaps', async () => {
  tables.triage_runs = Array.from({ length: 50 }, (_, n) => run(n + 1, n % 10 === 9 ? { status: 'skipped' } : { succeeded: 1 }));
  const first = (await get('one')).body;
  assert.equal(first.runs.length, 20);
  const second = (await get('runs', { id: rule }, '?before=' + encodeURIComponent(first.next))).body;
  const third = (await get('runs', { id: rule }, '?before=' + encodeURIComponent(second.next))).body;
  assert.deepEqual([second.runs.length, third.runs.length, third.next], [20, 5, null]);
  assert.equal(new Set([...first.runs, ...second.runs, ...third.runs].map(r => r.id)).size, 45);
  assert.equal((await get('runs', { id: rule }, '?before=yesterday')).status, 400);
});

test('details and one run say what happened to each email', async () => {
  tables.triage_rules = [row({ action: { type: 'forward', to: ['books@example.org'], note: 'private note' } })];
  tables.triage_runs = [run(5, { queued: 2, matched: 2 })];
  tables.triage_run_items = [1, 2].map(n => ({ id: id(200 + n), run_id: id(105), rule_id: rule, outcome: 'queued_for_approval', subject_redacted: 'Receipt ' + n,
    sender_redacted: 'shop@example.org', detail: { approval_id: id(300 + n), secret: 'hidden' }, created_at: ago(5) }));
  tables.send_approvals = [{ id: id(301), workspace_id: workspace, triage_rule_id: rule, status: 'pending', expires_at: null },
    { id: id(302), workspace_id: workspace, triage_rule_id: rule, status: 'approved', expires_at: null, decided_via: 'no_approval_rule' }];
  tables.scheduled_sends = [{ id: id(400), workspace_id: workspace, status: 'sent', approval_id: id(302), payload: { approval_id: id(302) } }];
  const { automation, runs } = (await get('one')).body;
  assert.deepEqual([automation.targets, automation.waiting, automation.withoutApproval], [['books@example.org'], 1, false]);
  assert.deepEqual(automation.filter, [{ field: 'from', value: 'news@example.org' }, { field: 'unread', value: true }]);
  assert.deepEqual([runs[0].forwards.waiting, runs[0].forwards.sent], [1, 1]);
  const detail = (await get('run', { id: rule, runId: id(105) })).body;
  assert.deepEqual(detail.items.map((i: Row) => [i.outcome, i.forward, i.withoutApproval]), [['queued', 'waiting', false], ['queued', 'sent', true]]);
  assert.ok(!JSON.stringify(detail).includes('hidden'));
  covered = { data: null, error: { message: 'x' } };
  assert.equal((await get('one')).body.automation.withoutApproval, null);
});

test('a failed read is an error, never an empty list, and a missing session stays one', async () => {
  for (const table of ['triage_rules', 'send_approvals', 'triage_runs_with_results']) {
    failing = table;
    const { status, body } = await get('list');
    assert.deepEqual([status, body], [503, { error: 'Mobile request unavailable' }]);
  }
  denied = 401;
  assert.equal((await get('list')).status, 401);
  assert.equal((await turn(false)).status, 401);
});
