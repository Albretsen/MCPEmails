import { createHash } from 'node:crypto';
import type { createBearerClient } from '@/lib/supabase/bearer';
import type { Database } from '@/types/database.types';
import { canDecide } from '@/lib/approvals/decide';
import {
  canonicalJson, hasSenderWarning, isExactAddress, NO_APPROVAL_DEFAULT_LIMIT, NO_APPROVAL_MAX_NAME,
  NO_APPROVAL_MAX_RECIPIENTS, noApprovalWriteError, validateNoApprovalInput,
} from '@/lib/approvals/no-approval';
import { deleteNoApprovalRule, readNoApprovalOverview, saveNoApprovalRule } from '@/lib/approvals/no-approval-store';
import { RECIPIENT_RULE_HOLD_REASON } from '@/lib/approvals/access';
import { readPayload } from '@/lib/approvals/payload';
import { validateFilter, validateFilterForProvider } from '@/lib/automations/rules';
import { loadRevision } from './approvals';
import { MobileError, type MobileContext } from './auth';

/**
 * "Always allow" on the phone: the dashboard's no-approval rules, made from one
 * held automation forward.
 *
 * The phone names the approval it showed and echoes the version it was given.
 * Recipients, automation and inbox always come from the stored request, so
 * neither the phone nor the assistant can widen or word a rule. The database
 * compares the automation with the one shown, under a lock, as it saves
 * (no_approval_rule_from_forward). Writes run as the person's own session.
 */
type Auth = ReturnType<typeof createBearerClient>;
type Approval = Database['public']['Tables']['send_approvals']['Row'];
type Condition = { field: string; value: string | boolean };
type Plan = {
  triageRuleId: string; mailboxId: string; recipients: string[]; automation: string;
  conditions: Condition[]; note: string; version: string;
  /** The automation as read here, for the database to compare. */
  expected: { filter: unknown; action: unknown; inbox_id: string; api_key_id: string };
};
/**
 * saved: forwards like this go without approval now. changed: the request no
 * longer allows a rule. blocked: a person switched this off or paused it, which
 * is theirs to undo. unknown: it may or may not be saved, and asking again tells.
 */
export type AllowResult = 'saved' | 'changed' | 'blocked' | 'unknown';
export type RuleResult = 'done' | 'changed' | 'gone' | 'blocked';

// A rule can only be made right after the decision it belongs to.
const DECISION_WINDOW = 30 * 60_000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Control, format (bidi, zero-width) and line or paragraph separator characters
// can fake or reorder a line of what the person agrees to.
const hidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const visible = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ');

// Gmail and Outlook read some values as search operators ("-invoice",
// "in:inbox", "larger:1", "OR", a trailing *), also between other words and
// inside quotes, so the automation would match
// other mail than the words say. Only plain words and addresses pass, for every
// provider: a value turned away here only means no option on the phone.
const words = /^[\p{L}\p{N}@][\p{L}\p{N}\p{M} .@_'’&#+-]*$/u;
const operator = /^(and|or|not|near|onear|words|xrank|around)$/i;
function literal(field: string, value: string) {
  if (field === 'since' || field === 'before') return true; // validateFilter: ISO dates only
  // from:me is the mailbox itself on Gmail.
  return words.test(value) && /[\p{L}\p{N}]/u.test(value) && !value.split(/\s+/).some(word => operator.test(word) || /^[-+]/.test(word)) &&
    !(['from', 'to', 'cc'].includes(field) && /^me$/i.test(value));
}

/** The held text is the note, then the inbox signature if it has one (signature-compose.ts). */
const sameNote = (held: string, note: string) => held === note || held.startsWith(note + '\n\n-- \n');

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
  // An automation only ever fills in `to` and a plain note.
  if ([source.cc, source.bcc, source.html_body].some(value => Array.isArray(value) ? value.length : value)) return null;
  const recipients = [...new Set(addressList(source.to))].sort();
  if (!recipients.length || recipients.length > NO_APPROVAL_MAX_RECIPIENTS || !recipients.every(isExactAddress)) return null;

  const [box, automation] = await Promise.all([
    ctx.db.from('inboxes').select('status,visibility,owner_user_id,provider').eq('id', row.inbox_id)
      .eq('workspace_id', ctx.workspaceId).is('deleted_at', null).is('parked_at', null).maybeSingle(),
    ctx.db.from('triage_rules').select('id,name,filter,action,inbox_id,api_key_id').eq('id', row.triage_rule_id)
      .eq('workspace_id', ctx.workspaceId).is('deleted_at', null).maybeSingle(),
  ]);
  if (box.error || automation.error) throw new MobileError(503);
  const rule = automation.data;
  if (box.data?.status !== 'active' || !rule || rule.inbox_id !== row.inbox_id) return null;
  // Only the owner decides for a private mailbox, whatever the workspace role.
  if (box.data.visibility === 'private' && box.data.owner_user_id !== ctx.userId) return null;
  const action = rule.action as { type?: unknown; to?: unknown; note?: unknown };
  // The held email shows what the rule would send. It has to be what the
  // automation sends now, not what it sent when this was held.
  if (action.type !== 'forward' || canonicalJson([...new Set(addressList(action.to))].sort()) !== canonicalJson(recipients)) return null;
  const note = action.note ?? '';
  if (typeof note !== 'string' || hidden.test(note.replaceAll('\n', '')) || !sameNote(typeof source.body === 'string' ? source.body : '', note)) return null;
  if (!rule.name.trim() || hidden.test(rule.name)) return null;
  // The person must be able to read every condition they agree to.
  const filter = validateFilter(rule.filter);
  // Nor one the provider ignores, such as an attachment on plain IMAP.
  if (!filter.ok || !validateFilterForProvider(filter.value, box.data.provider).ok) return null;
  const conditions = Object.entries(filter.value).map(([field, value]) => ({
    // Gmail has no search for the text alone: it matches the whole message.
    field: field === 'body' && box.data?.provider === 'gmail' ? 'text' : field, value: value as string | boolean,
  }));
  if (conditions.some(({ field, value }) => typeof value === 'string' && !literal(field, value))) return null;
  const { filter: match, inbox_id, api_key_id } = rule;
  const expected = { filter: match, action: rule.action, inbox_id, api_key_id };
  return {
    triageRuleId: rule.id, mailboxId: row.inbox_id, recipients, conditions, note, expected,
    // Runs of spaces could push text onto a line of its own.
    automation: rule.name.replace(/\s+/gu, ' ').trim(),
    version: createHash('sha256').update(canonicalJson({
      approval: row.id, revision: row.revision, automation: rule.id, expected, recipients,
    })).digest('base64url'),
  };
}

type Decision = { result: 'open' | 'covered' | 'saved' | 'changed' | 'blocked' };
type Answer = { data: Decision | null; error: { code?: string; message?: string } | null };
/** Not in the generated types until the migration is live. */
type FromForward = { rpc(name: 'no_approval_rule_from_forward', args: {
  p_workspace_id: string; p_triage_rule_id: string; p_expected: Plan['expected']; p_recipients: string[]; p_name: string;
  p_daily_limit: number; p_time_zone: string; p_check_only: boolean;
}): PromiseLike<Answer> };

function decide(ctx: MobileContext, auth: Auth, { triageRuleId, expected, recipients }: Plan, timeZone: string, check: boolean) {
  const more = recipients.length > 1 ? ' +' + (recipients.length - 1) : '';
  return (auth as unknown as FromForward).rpc('no_approval_rule_from_forward', {
    p_workspace_id: ctx.workspaceId, p_triage_rule_id: triageRuleId, p_expected: expected, p_recipients: recipients,
    // Not the automation's name: an assistant may have written that one, and
    // every member can read a rule's name.
    p_name: recipients[0].slice(0, NO_APPROVAL_MAX_NAME - more.length) + more,
    p_daily_limit: NO_APPROVAL_DEFAULT_LIMIT, p_time_zone: timeZone, p_check_only: check,
  });
}

/**
 * The option for the request on screen. null: show nothing. That includes a
 * database without no_approval_rule_from_forward: there is no unchecked way in.
 */
export async function allowOffer(ctx: MobileContext, auth: Auth, body: Record<string, unknown>) {
  const { row } = await loadRevision(ctx, body);
  const target = await plan(ctx, row);
  if (!target) return null;
  const { data, error } = await decide(ctx, auth, target, 'UTC', true);
  if (error || data?.result !== 'open') return null;
  const { recipients, automation, conditions, note, version } = target;
  return { recipients, automation, conditions, note, version, dailyLimit: NO_APPROVAL_DEFAULT_LIMIT };
}

/**
 * Runs after the approval, never before or with it: the email is what the person
 * asked for, and a rule without its decision must not exist. One transaction, so
 * it is saved or it is not, and repeating it finds the first one's rule.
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
      row.revision !== revision) return 'changed';
  const target = await plan(ctx, row);
  if (!target || target.version !== version) return 'changed';
  // Too late to make one, but a late retry still hears whether the first try did.
  const late = !(decided > Date.now() - DECISION_WINDOW);
  const answer = await decide(ctx, auth, target, timeZone.slice(0, 64), late);
  // A refusal by the database rolled everything back. Any other error says nothing.
  if (answer.error) return noApprovalWriteError(answer.error).status < 500 ? 'changed' : 'unknown';
  switch (answer.data?.result) {
    case 'saved': case 'covered': return 'saved';
    case 'open': return 'changed';
    case 'changed': case 'blocked': return answer.data.result;
    default: return 'unknown';
  }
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
    ctx.db.from('no_approval_rules').select('id,updated_at,no_approval_rule_automations(triage_rule_id,triage_rules(deleted_at))').eq('workspace_id', ctx.workspaceId),
    ctx.db.from('inboxes').select('id,email_address').eq('workspace_id', ctx.workspaceId).in('id', ctx.inboxIds),
  ]);
  if (!read || stamps.error || boxes.error) throw new MobileError(503);
  const versions = new Map(stamps.data.map(rule => [rule.id, rule]));
  const emails = new Map(boxes.data.map(box => [box.id, box.email_address]));
  const overview = read.overview as Overview;
  return {
    canManage: canDecide(ctx.role),
    pausedAll: overview.paused_all === true,
    rules: (overview.rules ?? []).flatMap(rule => {
      const stored = versions.get(rule.id);
      if (!stored) return [];
      const inboxes = rule.inbox_ids?.flatMap(id => emails.get(id) ?? []) ?? [];
      return {
        id: rule.id, version: stored.updated_at, name: visible(rule.name), recipients: rule.recipients,
        allAutomations: rule.scope === 'all_automations',
        automations: rule.automations.map(({ name, voided }) => ({ name: visible(name), changed: voided })),
        // Resuming switches these on as well, so whoever can resume is told.
        otherAutomations: !canDecide(ctx.role) || rule.scope === 'all_automations' ? 0 :
          stored.no_approval_rule_automations.filter(a => a.triage_rules && !a.triage_rules.deleted_at).length - rule.automations.length,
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
