import { createHash } from 'node:crypto';
import type { createBearerClient } from '@/lib/supabase/bearer';
import type { Database } from '@/types/database.types';
import { canDecide } from '@/lib/approvals/decide';
import {
  canonicalJson, hasSenderWarning, isExactAddress, NO_APPROVAL_DEFAULT_LIMIT, NO_APPROVAL_MAX_NAME,
  NO_APPROVAL_MAX_RECIPIENTS, noApprovalWriteError, validateNoApprovalInput, type NoApprovalInput,
} from '@/lib/approvals/no-approval';
import { deleteNoApprovalRule, readNoApprovalOverview, saveNoApprovalRule } from '@/lib/approvals/no-approval-store';
import { RECIPIENT_RULE_HOLD_REASON } from '@/lib/approvals/access';
import { readPayload } from '@/lib/approvals/payload';
import { validateFilter } from '@/lib/automations/rules';
import { neutralizeText } from '@/lib/textSafety';
import { loadRevision } from './approvals';
import { MobileError, type MobileContext } from './auth';

/**
 * "Always allow" on the phone: the dashboard's no-approval rules, made from one
 * held automation forward.
 *
 * The phone names the approval it showed and echoes the version it was given.
 * Recipients, automation and inbox always come from the stored request, so
 * neither the phone nor the assistant can widen or word a rule. Writes run as
 * the person's own session (no_approval_rule_save checks auth.uid()).
 */
type Auth = ReturnType<typeof createBearerClient>;
type Approval = Database['public']['Tables']['send_approvals']['Row'];
type Condition = { field: string; value: string | boolean };
type Plan = {
  triageRuleId: string; mailboxId: string; recipients: string[]; automation: string;
  conditions: Condition[]; version: string;
};
/** blocked: a person switched this off or paused it. That is theirs to undo, on the rule itself. */
export type AllowResult = 'saved' | 'changed' | 'blocked' | 'retry';
export type RuleResult = 'done' | 'changed' | 'gone' | 'blocked';

// A rule can only be made right after the decision it belongs to.
const DECISION_WINDOW = 30 * 60_000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const plain = (value: string) => !/[\r\n\t]/.test(value) && neutralizeText(value) === value;

function addressList(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) && value.every(v => typeof v === 'string')
    ? value.map((v: string) => v.trim().toLowerCase()) : null;
}

/** What a rule for this held forward would allow, or null when none may be offered. */
async function plan(ctx: MobileContext, row: Approval): Promise<Plan | null> {
  if (ctx.fixture || !canDecide(ctx.role) || row.workspace_id !== ctx.workspaceId ||
      row.operation !== 'email_forward' || !row.triage_rule_id || !ctx.inboxIds.includes(row.inbox_id) ||
      row.hold_reason === RECIPIENT_RULE_HOLD_REASON || hasSenderWarning(row.no_approval_wait_reason)) return null;
  const source = readPayload(row);
  if (!source || source.inbox_id !== row.inbox_id) return null;
  const lists = [addressList(source.to), addressList(source.cc), addressList(source.bcc)];
  if (lists.includes(null)) return null;
  const recipients = [...new Set(lists.flatMap(list => list!))].sort();
  if (!recipients.length || recipients.length > NO_APPROVAL_MAX_RECIPIENTS || !recipients.every(isExactAddress)) return null;

  const [box, automation] = await Promise.all([
    ctx.db.from('inboxes').select('status,visibility,owner_user_id').eq('id', row.inbox_id)
      .eq('workspace_id', ctx.workspaceId).is('deleted_at', null).is('parked_at', null).maybeSingle(),
    ctx.db.from('triage_rules').select('id,name,filter,action,inbox_id,api_key_id').eq('id', row.triage_rule_id)
      .eq('workspace_id', ctx.workspaceId).is('deleted_at', null).maybeSingle(),
  ]);
  if (box.error || automation.error) throw new MobileError(503);
  const rule = automation.data;
  if (box.data?.status !== 'active' || !rule || rule.inbox_id !== row.inbox_id) return null;
  // Only the owner decides for a private mailbox, whatever the workspace role.
  if (box.data.visibility === 'private' && box.data.owner_user_id !== ctx.userId) return null;
  const action = rule.action as { type?: unknown; to?: unknown };
  const allowed = action.type === 'forward' ? addressList(action.to) : null;
  if (!allowed || !recipients.every(address => allowed.includes(address))) return null;
  // The person must be able to read every condition they agree to.
  const filter = validateFilter(rule.filter);
  if (!filter.ok) return null;
  const conditions = Object.entries(filter.value).map(([field, value]) => ({ field, value: value as string | boolean }));
  if (conditions.some(({ value }) => typeof value === 'string' && !plain(value))) return null;
  const { filter: match, inbox_id, api_key_id } = rule;
  return {
    triageRuleId: rule.id, mailboxId: row.inbox_id, recipients, conditions,
    automation: plain(rule.name) ? rule.name : '',
    version: createHash('sha256').update(canonicalJson({
      approval: row.id, revision: row.revision, automation: rule.id, filter: match, action, inbox_id, api_key_id, recipients,
    })).digest('base64url'),
  };
}

type Coverage = 'covered' | 'open' | 'blocked';
/** The database decides, exactly as it does when the automation runs. */
async function coverage(ctx: MobileContext, { triageRuleId, recipients }: Plan): Promise<Coverage> {
  const [result, state] = await Promise.all([
    ctx.db.rpc('no_approval_evaluate', { p_triage_rule_id: triageRuleId, p_recipients: recipients }),
    ctx.db.from('no_approval_workspace_state').select('paused_at').eq('workspace_id', ctx.workspaceId).maybeSingle(),
  ]);
  if (result.error || state.error) throw new MobileError(503);
  const { covered, reason } = result.data as { covered?: boolean; reason?: string | null };
  if (state.data?.paused_at) return 'blocked';
  if (covered === true) return 'covered';
  // Any reason means a person already made a rule that touches this. A second
  // rule would go around the one they switched off, paused or have to re-check.
  return covered === false && reason === null ? 'open' : 'blocked';
}

/** The option for the request on screen. null: show nothing. */
export async function allowOffer(ctx: MobileContext, body: Record<string, unknown>) {
  const { row } = await loadRevision(ctx, body);
  const target = await plan(ctx, row);
  if (!target || await coverage(ctx, target) !== 'open') return null;
  const { recipients, automation, conditions, version } = target;
  return { recipients, automation, conditions, version, dailyLimit: NO_APPROVAL_DEFAULT_LIMIT };
}

/**
 * Runs after the approval, never before or with it: the email is what the person
 * asked for, and a rule without its decision must not exist. Safe to repeat.
 */
export async function allowAlways(ctx: MobileContext, auth: Auth, body: Record<string, unknown>): Promise<AllowResult> {
  const { id, mailboxId, createdAt, revision, version, timeZone } = body;
  if (typeof id !== 'string' || !uuid.test(id) || typeof mailboxId !== 'string' || typeof createdAt !== 'string' ||
      !Number.isSafeInteger(revision) || typeof version !== 'string' || typeof timeZone !== 'string') throw new MobileError(400);
  if (!canDecide(ctx.role) || !ctx.inboxIds.includes(mailboxId)) return 'changed';
  const { data: row, error } = await ctx.db.from('send_approvals').select('*')
    .eq('id', id).eq('workspace_id', ctx.workspaceId).eq('inbox_id', mailboxId).maybeSingle();
  if (error) throw new MobileError(503);
  const decided = Date.parse(row?.decided_at ?? '');
  if (!row || row.status !== 'approved' || row.decided_by !== ctx.userId || row.created_at !== createdAt ||
      row.revision !== revision || !(decided > Date.now() - DECISION_WINDOW)) return 'changed';
  const target = await plan(ctx, row);
  if (!target || target.version !== version) return 'changed';
  const before = await coverage(ctx, target);
  if (before !== 'open') return before === 'covered' ? 'saved' : 'blocked';

  const { recipients } = target;
  const more = recipients.length > 1 ? ' +' + (recipients.length - 1) : '';
  const input: NoApprovalInput = {
    // Not the automation's name: an assistant may have written that one, and
    // every member can read a rule's name.
    name: recipients[0].slice(0, NO_APPROVAL_MAX_NAME - more.length) + more,
    recipients, scope: 'chosen_automations', automation_ids: [target.triageRuleId], inbox_ids: [target.mailboxId],
    daily_limit: NO_APPROVAL_DEFAULT_LIMIT, time_zone: zone(timeZone), verified_senders_only: true, enabled: false,
  };
  // Saved off, checked, then switched on. Whatever interrupts this leaves a
  // rule that allows nothing.
  const created = await saveNoApprovalRule(auth, ctx.workspaceId, null, input);
  if (created.error || !created.data) return refusal(created.error);
  const ruleId = created.data;
  try {
    if (await hasEarlierTwin(ctx, ruleId, target)) {
      await deleteNoApprovalRule(auth, ctx.workspaceId, ruleId);
      return await coverage(ctx, target) === 'covered' ? 'saved' : 'retry';
    }
    // Saving recorded the automation as it stands now. Make sure that is still
    // the one the person read about.
    if ((await plan(ctx, row))?.version !== version) {
      await deleteNoApprovalRule(auth, ctx.workspaceId, ruleId);
      return 'changed';
    }
    const enabled = await saveNoApprovalRule(auth, ctx.workspaceId, ruleId, { ...input, enabled: true });
    if (!enabled.error && await coverage(ctx, target) === 'covered') return 'saved';
    await deleteNoApprovalRule(auth, ctx.workspaceId, ruleId);
    return refusal(enabled.error);
  } catch {
    await Promise.resolve(deleteNoApprovalRule(auth, ctx.workspaceId, ruleId)).catch(() => {});
    return 'retry';
  }
}

function refusal(error: { code?: string; message?: string } | null): AllowResult {
  return error && noApprovalWriteError(error).status < 500 ? 'changed' : 'retry';
}

function zone(value: string) {
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone; }
  catch { return 'UTC'; }
}

/** Two taps that both got this far: the first keeps its rule. */
async function hasEarlierTwin(ctx: MobileContext, ruleId: string, { triageRuleId, mailboxId, recipients }: Plan) {
  const { data, error } = await ctx.db.from('no_approval_rules')
    .select('id,recipients,inbox_ids,created_at,no_approval_rule_automations(triage_rule_id)')
    .eq('workspace_id', ctx.workspaceId).eq('created_by', ctx.userId).eq('scope', 'chosen_automations')
    .order('created_at').order('id');
  if (error) throw new MobileError(503);
  const same = data.filter(rule => canonicalJson([[...rule.recipients].sort(), rule.inbox_ids,
    rule.no_approval_rule_automations.map(a => a.triage_rule_id)]) === canonicalJson([recipients, [mailboxId], [triageRuleId]]));
  return same.length > 1 && same[0].id !== ruleId;
}

type Overview = {
  paused_all?: boolean;
  rules?: Array<{
    id: string; name: string; recipients: string[]; scope: string; inbox_ids: string[] | null; daily_limit: number;
    used_today: number; verified_senders_only: boolean; enabled: boolean; paused_at: string | null;
    automations: { name: string; voided: boolean }[];
  }>;
};

/** The dashboard's list, for the same readers. */
export async function allowRules(ctx: MobileContext) {
  const [read, stamps, boxes] = await Promise.all([
    readNoApprovalOverview(ctx.db, ctx.workspaceId, ctx.userId),
    ctx.db.from('no_approval_rules').select('id,updated_at').eq('workspace_id', ctx.workspaceId),
    ctx.db.from('inboxes').select('id,email_address').eq('workspace_id', ctx.workspaceId).in('id', ctx.inboxIds),
  ]);
  if (!read || stamps.error || boxes.error) throw new MobileError(503);
  const versions = new Map(stamps.data.map(rule => [rule.id, rule.updated_at]));
  const emails = new Map(boxes.data.map(box => [box.id, box.email_address]));
  const overview = read.overview as Overview;
  return {
    canManage: canDecide(ctx.role),
    pausedAll: overview.paused_all === true,
    rules: (overview.rules ?? []).flatMap(rule => {
      const version = versions.get(rule.id);
      if (!version) return [];
      const inboxes = rule.inbox_ids?.flatMap(id => emails.get(id) ?? []) ?? [];
      return {
        id: rule.id, version, name: neutralizeText(rule.name), recipients: rule.recipients,
        allAutomations: rule.scope === 'all_automations',
        automations: rule.automations.map(({ name, voided }) => ({ name: neutralizeText(name), changed: voided })),
        allInboxes: rule.inbox_ids === null, inboxes, otherInboxes: (rule.inbox_ids?.length ?? 0) - inboxes.length,
        dailyLimit: rule.daily_limit, usedToday: rule.used_today, verifiedOnly: rule.verified_senders_only,
        state: !rule.enabled ? 'off' as const : rule.paused_at ? 'paused' as const : 'on' as const,
      };
    }),
  };
}

/** Pause, resume or remove. Nothing else about a rule can change from the phone. */
export async function changeRule(ctx: MobileContext, auth: Auth, body: Record<string, unknown>): Promise<RuleResult> {
  const { action, ruleId, version } = body;
  if (typeof ruleId !== 'string' || !uuid.test(ruleId) || typeof version !== 'string') throw new MobileError(400);
  if (!canDecide(ctx.role)) throw new MobileError(403);
  if (action === 'remove') {
    const { data, error } = await deleteNoApprovalRule(auth, ctx.workspaceId, ruleId);
    if (error) throw new MobileError(noApprovalWriteError(error).status);
    return data ? 'done' : 'gone';
  }
  const { data: rule, error } = await ctx.db.from('no_approval_rules')
    .select('*,no_approval_rule_automations(triage_rule_id,triage_rules(deleted_at,action))')
    .eq('workspace_id', ctx.workspaceId).eq('id', ruleId).maybeSingle();
  if (error) throw new MobileError(503);
  if (!rule) return 'gone';
  const resume = action === 'resume';
  // Resuming allows what the person read. Pausing is safe whatever changed.
  if (resume && rule.updated_at !== version) return 'changed';
  if (resume ? rule.enabled && !rule.paused_at : !rule.enabled) return 'done';
  // Every automation, also ones this person cannot see, or saving would drop
  // them. One that is gone or no longer forwards is refused by the database.
  const input = validateNoApprovalInput({ ...rule, automation_ids: rule.no_approval_rule_automations
    .filter(({ triage_rules: t }) => t && !t.deleted_at && (t.action as { type?: unknown }).type === 'forward')
    .map(a => a.triage_rule_id) });
  if (!input.ok) return 'blocked';
  // Only off then on clears a pause after failed sends, as on the dashboard.
  for (const enabled of resume && rule.enabled ? [false, true] : [resume]) {
    const saved = await saveNoApprovalRule(auth, ctx.workspaceId, ruleId, { ...input.value, enabled });
    if (saved.error) {
      const { status } = noApprovalWriteError(saved.error);
      if (status === 404) return 'gone';
      if (status === 400) return 'blocked';
      throw new MobileError(status === 403 ? 403 : 503);
    }
  }
  return 'done';
}
