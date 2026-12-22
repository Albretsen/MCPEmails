import type { Database } from '@/types/database.types';
import { canDecide } from '@/lib/approvals/decide';
import { enabledPatch, providerRefusal } from '@/lib/automations/enable';
import { assertKeyCanRunAction, automationHealth, isUuid, type StoredAction, type StoredFilter } from '@/lib/automations/rules';
import { attachForwardStates, forwardCountsByRun, type ForwardCounts } from '@/lib/automations/run-forward-state';
import { inboxHealth } from '@/lib/inboxes/health';
import { canManageMailbox } from '@/lib/workspace/roles';
import { MobileError, type MobileContext } from './auth';
import { notifyMobile } from './events';

// Automations on the phone: read them, and turn them on or off. Creating,
// editing, deleting and running one now stay on the web. The checks here are
// the web route's (app/api/automations), through the same functions.

type Tables = Database['public']['Tables'];
type Rule = Tables['triage_rules']['Row'];
type Run = Tables['triage_runs']['Row'];
type Box = Tables['inboxes']['Row'];

const ruleColumns = `id,inbox_id,api_key_id,name,enabled,filter,action,interval_minutes,include_past_mail,active_from,
  next_run_at,last_run_at,running_since,consecutive_failures,disabled_reason,paused_reason,paused_until,created_at`;
const boxColumns = 'id,email_address,display_name,provider,status,last_error,visibility,owner_user_id,parked_at';
const runColumns = 'id,rule_id,status,started_at,completed_at,matched,succeeded,queued,failed,error_code';
type RuleRow = Pick<Rule, 'id' | 'inbox_id' | 'api_key_id' | 'name' | 'enabled' | 'filter' | 'action' | 'interval_minutes' |
  'include_past_mail' | 'active_from' | 'next_run_at' | 'last_run_at' | 'running_since' | 'consecutive_failures' |
  'disabled_reason' | 'paused_reason' | 'paused_until' | 'created_at'>;
type RunRow = Pick<Run, 'id' | 'rule_id' | 'status' | 'started_at' | 'completed_at' | 'matched' | 'succeeded' | 'queued' | 'failed' | 'error_code'>;
type BoxRow = Pick<Box, 'id' | 'email_address' | 'display_name' | 'provider' | 'status' | 'last_error' | 'visibility' | 'owner_user_id' | 'parked_at'>;
type Loaded = RuleRow & { inboxes: BoxRow | null; last: RunRow[]; found: RunRow[] };

const maxRules = 200; // The web's list stops here too.
const batch = 100;
const runPage = 20;
// Most checks find nothing. Looking further back than this for the last one
// that did would read thousands of empty checks per automation.
const lookback = 30 * 86400000;

const actions = ['move', 'label', 'mark_read', 'forward', 'draft_reply'] as const;
const filters = ['from', 'to', 'cc', 'subject', 'body', 'text', 'unread', 'has_attachment', 'flagged', 'since', 'before'] as const;
const causes: Record<string, string> = {
  api_key_expired: 'connection_ended', api_key_unavailable: 'key_revoked', scope_denied: 'permission',
  inbox_not_permitted: 'mailbox_access', inbox_unavailable: 'mailbox', search_failed: 'search',
  folder_unresolved: 'folder', destination_folder_not_found: 'folder',
  invalid_filter: 'settings', invalid_action: 'settings', filter_unsupported: 'settings',
  plan_limit: 'plan', run_interrupted: 'interrupted', time_budget_exhausted: 'interrupted',
};
// The run's error text can quote the mail server. Only a closed set leaves here.
const causeOf = (code: string | null) => code && Object.hasOwn(causes, code) ? causes[code] : 'unknown';

const time = (value: string | null) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

function presentRun(run: RunRow, forwards?: Map<string, ForwardCounts>) {
  return {
    id: run.id, at: time(run.started_at)!, completedAt: time(run.completed_at),
    status: run.status === 'completed_with_errors' ? 'partial' : run.status === 'completed' || run.status === 'skipped' ? 'done'
      : run.status === 'running' ? 'running' : 'failed',
    matched: run.matched, done: run.succeeded, queued: run.queued, failed: run.failed,
    cause: run.status === 'failed' ? causeOf(run.error_code) : null,
    forwards: forwards?.get(run.id) ?? null,
  };
}

function presentRule(ctx: MobileContext, rule: Loaded, waiting: Map<string, number>, forwards: Map<string, ForwardCounts>) {
  const box = rule.inboxes!;
  const [last, found] = [rule.last[0] ?? null, rule.found[0]];
  const health = automationHealth({ ...rule, last_run: last });
  const stopped = health.state === 'auto_disabled';
  const action = rule.action as { type?: unknown } | null;
  // Parking an inbox pauses its rules with no end date ('infinity').
  const until = time(rule.paused_until);
  const paused = rule.enabled && rule.paused_until && (!until || Date.parse(until) > Date.now())
    ? { reason: rule.paused_reason === 'inbox_parked' ? 'parked' : 'plan', until } : null;
  const next = time(rule.next_run_at);
  return {
    id: rule.id, name: rule.name,
    action: actions.find(type => type === action?.type) ?? 'unknown',
    state: rule.enabled ? 'on' : stopped ? 'stopped' : 'off',
    failing: health.state === 'failing',
    cause: health.state === 'ok' ? null : causeOf(health.errorCode),
    failures: health.consecutiveFailures,
    mailbox: {
      id: box.id, email: box.email_address, name: box.display_name,
      state: box.parked_at ? 'parked' : inboxHealth(box),
      canReconnect: canManageMailbox(ctx.role, box, ctx.userId),
    },
    running: !!rule.running_since,
    paused,
    waiting: waiting.get(rule.id) ?? 0,
    // What turning it on picks up, from triage-engine.ts: 'all' also covers mail
    // already in the inbox, 'missed' covers mail since it was first started,
    // 'new' (never started) only mail that arrives from then on.
    catchUp: rule.include_past_mail ? 'all' : rule.active_from ? 'missed' : 'new',
    intervalMinutes: rule.interval_minutes,
    nextCheckAt: rule.enabled && !paused && next && Date.parse(next) > Date.now() ? next : null,
    lastCheckAt: time(last?.started_at ?? rule.last_run_at),
    stoppedAt: stopped && last?.status === 'failed' ? time(last.started_at) : null,
    result: found ? presentRun(found, forwards) : null,
  };
}

/** One statement for the rules, each with its latest check and the latest one
 * that found mail. PostgREST limits an embed per parent, on (rule_id, started_at). */
async function loadRules(ctx: MobileContext, id?: string): Promise<Loaded[]> {
  const rows: Loaded[] = [];
  for (let from = 0; from < maxRules; from += batch) {
    let query = ctx.db.from('triage_rules')
      .select(`${ruleColumns},inboxes(${boxColumns}),
        last:triage_runs!triage_runs_rule_id_fkey(${runColumns}),found:triage_runs!triage_runs_rule_id_fkey(${runColumns})`)
      .eq('workspace_id', ctx.workspaceId).is('deleted_at', null)
      .order('started_at', { referencedTable: 'last', ascending: false }).limit(1, { referencedTable: 'last' })
      .or('succeeded.gt.0,queued.gt.0,failed.gt.0', { referencedTable: 'found' })
      .gte('found.started_at', new Date(Date.now() - lookback).toISOString())
      .order('started_at', { referencedTable: 'found', ascending: false }).limit(1, { referencedTable: 'found' });
    if (id) query = query.eq('id', id);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(from, from + batch - 1)
      .overrideTypes<Loaded[], { merge: false }>();
    if (error || !data) throw new MobileError(503);
    rows.push(...data);
    if (id || data.length < batch) break;
  }
  // Someone else's private inbox: the rule is not this reader's to see.
  return rows.filter(rule => rule.inboxes && ctx.inboxIds.includes(rule.inbox_id));
}

/** Forwards waiting for a decision, as Attention lists them. */
async function readWaiting(ctx: MobileContext, rules: Loaded[]) {
  const counts = new Map<string, number>();
  const own = new Set(rules.filter(rule => !rule.inboxes!.parked_at).map(rule => rule.id));
  if (!own.size) return counts;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.db.from('send_approvals').select('id,triage_rule_id')
      .eq('workspace_id', ctx.workspaceId).eq('status', 'pending').or('expires_at.is.null,expires_at.gt.now')
      .not('triage_rule_id', 'is', null).order('id').range(from, from + 999);
    if (error || !data) throw new MobileError(503);
    for (const { triage_rule_id: id } of data) if (id && own.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    if (data.length < 1000) return counts;
  }
}

async function present(ctx: MobileContext, rules: Loaded[]) {
  const [waiting, forwards] = await Promise.all([readWaiting(ctx, rules),
    forwardCountsByRun(ctx.db, ctx.workspaceId, rules.flatMap(rule => rule.found))]);
  return rules.map(rule => presentRule(ctx, rule, waiting, forwards));
}

const envelope = (ctx: MobileContext) => ({
  user: { id: ctx.userId }, workspaceId: ctx.workspaceId, canManage: canDecide(ctx.role),
});

export async function listAutomations(ctx: MobileContext) {
  return { ...envelope(ctx), automations: ctx.inboxIds.length ? await present(ctx, await loadRules(ctx)) : [] };
}

async function readRuns(ctx: MobileContext, id: string, before: string | null) {
  // Checks that found nothing are most of the log and say nothing.
  let query = ctx.db.from('triage_runs').select(runColumns).eq('rule_id', id).eq('workspace_id', ctx.workspaceId)
    .neq('status', 'skipped').order('started_at', { ascending: false }).limit(runPage + 1);
  if (before) query = query.lt('started_at', before);
  const { data, error } = await query;
  if (error || !data) throw new MobileError(503);
  const runs = data.slice(0, runPage);
  const forwards = await forwardCountsByRun(ctx.db, ctx.workspaceId, runs);
  return { runs: runs.map(run => presentRun(run, forwards)),
    // The exact stored time: rounding it to milliseconds would repeat a row.
    next: data.length > runPage ? runs[runs.length - 1].started_at : null };
}

async function detail(ctx: MobileContext, rule: Loaded) {
  const action = rule.action as Record<string, unknown> | null;
  const filter = rule.filter as Record<string, unknown> | null;
  const text = (value: unknown) => typeof value === 'string' && value ? [value] : [];
  const [[row], coverage] = await Promise.all([present(ctx, [rule]),
    action?.type === 'forward' ? ctx.db.rpc('no_approval_workspace_coverage', { p_workspace_id: ctx.workspaceId }) : null]);
  return { ...row,
    filter: filters.flatMap(field => {
      const value = filter?.[field];
      return typeof value === 'boolean' || (typeof value === 'string' && value) ? [{ field, value }] : [];
    }),
    targets: action?.type === 'move' ? text(action.folder) : action?.type === 'label' ? text(action.label)
      : action?.type === 'forward' && Array.isArray(action.to) ? action.to.flatMap(text) : [],
    // Unknown when it cannot be read: the phone then says neither.
    withoutApproval: action?.type !== 'forward' ? false : coverage?.error || !coverage?.data ? null
      : coverage.data.some(item => item.triage_rule_id === rule.id && item.runs_without_approval),
  };
}

async function find(ctx: MobileContext, id: string) {
  return isUuid(id) && ctx.inboxIds.length ? (await loadRules(ctx, id))[0] : undefined;
}

// A deleted automation, another workspace's, or one on someone else's private
// inbox all answer the same: gone. Not a 403, which signs the phone out.
export async function readAutomation(ctx: MobileContext, id: string) {
  const rule = await find(ctx, id);
  if (!rule) return { ...envelope(ctx), automation: null, runs: [], next: null };
  const [automation, page] = await Promise.all([detail(ctx, rule), readRuns(ctx, id, null)]);
  return { ...envelope(ctx), automation, ...page };
}

export async function readAutomationRuns(ctx: MobileContext, id: string, before: string | null) {
  if (before && (before.length > 40 || !/^\d{4}-[\dT:.+Z-]+$/.test(before) || !Number.isFinite(Date.parse(before)))) throw new MobileError(400);
  if (!await find(ctx, id)) return { ...envelope(ctx), runs: [], next: null };
  return { ...envelope(ctx), ...await readRuns(ctx, id, before) };
}

export async function readAutomationRun(ctx: MobileContext, id: string, runId: string) {
  const gone = { ...envelope(ctx), run: null, items: [] };
  const rule = await find(ctx, id);
  if (!rule || !isUuid(runId)) return gone;
  const { data: run, error } = await ctx.db.from('triage_runs').select(runColumns)
    .eq('id', runId).eq('rule_id', id).eq('workspace_id', ctx.workspaceId).maybeSingle();
  if (error) throw new MobileError(503);
  if (!run) return gone;
  const [items, forwards] = await Promise.all([
    ctx.db.from('triage_run_items').select('id,outcome,subject_redacted,sender_redacted,detail,created_at')
      .eq('run_id', runId).eq('rule_id', id).order('created_at').order('id').limit(200),
    forwardCountsByRun(ctx.db, ctx.workspaceId, [run])]);
  if (items.error || !items.data) throw new MobileError(503);
  const stated = await attachForwardStates(ctx.db, ctx.workspaceId, items.data);
  return { ...envelope(ctx), run: presentRun(run, forwards), items: stated.map(item => ({
    id: item.id, subject: item.subject_redacted, sender: item.sender_redacted,
    outcome: item.outcome === 'applied' ? 'done' : item.outcome === 'queued_for_approval' ? 'queued'
      : item.outcome === 'failed' ? 'failed' : 'skipped',
    forward: item.forward_state ?? null, withoutApproval: item.forward_note?.sent_without_approval === true,
  })) };
}

type Outcome = 'saved' | 'running' | 'key_missing_scope' | 'invalid' | 'changed' | 'gone';

/** On or off, exactly as the web does it. Always answers with the row as it is
 * now, so a phone that lost the race shows the truth and not its own guess. */
export async function setAutomationEnabled(ctx: MobileContext, id: string, body: unknown) {
  if (!canDecide(ctx.role)) throw new MobileError(403);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2) throw new MobileError(400);
  const { enabled, workspaceId } = body as Record<string, unknown>;
  if (typeof enabled !== 'boolean' || typeof workspaceId !== 'string') throw new MobileError(400);
  if (workspaceId !== ctx.workspaceId) throw new MobileError(409);
  const answer = async (outcome: Outcome) => {
    const rule = await find(ctx, id);
    return { ...envelope(ctx), outcome: rule ? outcome : 'gone' as Outcome, automation: rule ? await detail(ctx, rule) : null };
  };
  const rule = await find(ctx, id);
  if (!rule) return answer('gone');
  if (rule.enabled === enabled) return answer('saved');
  if (enabled) {
    const action = rule.action as StoredAction | null;
    if (await providerRefusal(ctx.db, ctx.workspaceId, rule.inbox_id, action, rule.filter as StoredFilter | null)) return answer('invalid');
    if (await assertKeyCanRunAction(ctx.db, ctx.workspaceId, rule.api_key_id, action)) return answer('key_missing_scope');
    if (rule.running_since) return answer('running');
  }
  // Written only over the state this decision was made from.
  let update = ctx.db.from('triage_rules').update({ updated_at: new Date().toISOString(), ...enabledPatch(enabled) })
    .eq('id', id).eq('workspace_id', ctx.workspaceId).eq('inbox_id', rule.inbox_id).eq('enabled', !enabled).is('deleted_at', null);
  if (enabled) update = update.eq('api_key_id', rule.api_key_id).is('running_since', null);
  const { data, error } = await update.select('id');
  if (error || !data) throw new MobileError(503);
  if (data.length) notifyMobile(ctx.workspaceId, rule.inbox_id);
  const result = await answer(data.length ? 'saved' : 'changed');
  // Someone else made the same change first: that is what was asked for.
  if (result.outcome === 'changed' && result.automation && (result.automation.state === 'on') === enabled) result.outcome = 'saved';
  return result;
}
