import { isRecord } from '../settings/contract.ts';

export type Action = 'move' | 'label' | 'mark_read' | 'forward' | 'draft_reply' | 'unknown';
export type Cause = 'mailbox' | 'connection_ended' | 'key_revoked' | 'permission' | 'mailbox_access' | 'search' |
  'folder' | 'settings' | 'interrupted' | 'plan' | 'unknown';
export type Forwards = Record<'waiting' | 'sending' | 'sent' | 'failed' | 'rejected' | 'expired', number>;
export type Run = {
  id: string; at: string; completedAt: string | null; status: 'done' | 'partial' | 'failed' | 'running';
  /** What this run did, as it recorded it. Null when it isn't on record. */
  action: Action | null;
  matched: number; done: number; queued: number; failed: number; cause: Cause | null; forwards: Forwards | null;
};
export type Automation = {
  id: string; name: string; action: Action; state: 'on' | 'off' | 'stopped'; failing: boolean; cause: Cause | null; failures: number;
  mailbox: { id: string; email: string; name: string | null; canReconnect: boolean;
    state: 'ok' | 'reconnect_required' | 'unavailable' | 'parked' };
  running: boolean; paused: { reason: 'plan' | 'parked'; until: string | null } | null;
  waiting: number; catchUp: 'missed' | 'all' | 'new';
  intervalMinutes: number; nextCheckAt: string | null; lastCheckAt: string | null; stoppedAt: string | null; result: Run | null;
  targets: string[];
  /** Forwards go out with nobody asked. Null: not known. */
  withoutApproval: boolean | null;
  /** Names the automation as shown here. Turning it on sends it back. */
  version: string;
};
export type Filter = { field: string; value: string | boolean };
export type Detail = Automation & { filter: Filter[] };
export type Item = {
  id: string; subject: string | null; sender: string | null; outcome: 'done' | 'queued' | 'failed' | 'skipped';
  action: Action | null; forward: keyof Forwards | 'closed' | null; withoutApproval: boolean;
};
export type Outcome = 'saved' | 'running' | 'key_missing_scope' | 'invalid' | 'changed' | 'gone';

const actions = ['move', 'label', 'mark_read', 'forward', 'draft_reply'];
const causes = ['mailbox', 'connection_ended', 'key_revoked', 'permission', 'mailbox_access', 'search', 'folder', 'settings', 'interrupted', 'plan'];
const states = ['waiting', 'sending', 'sent', 'failed', 'rejected', 'expired'] as const;

class Unreadable extends Error {}
function need(ok: unknown): asserts ok { if (!ok) throw new Unreadable('Unreadable automation'); }
const one = <T extends string>(value: unknown, allowed: readonly T[]) => { need(allowed.includes(value as T)); return value as T; };
const text = (value: unknown) => { need(typeof value === 'string' && value); return value as string; };
const words = (value: unknown) => typeof value === 'string' && value ? value : null;
const count = (value: unknown) => { need(Number.isSafeInteger(value) && Number(value) >= 0); return value as number; };
const date = (value: unknown) => { need(typeof value === 'string' && Number.isFinite(Date.parse(value))); return value as string; };
const maybeDate = (value: unknown) => value === null || value === undefined ? null : date(value);
const cause = (value: unknown): Cause | null => value === null || value === undefined ? null
  : causes.includes(value as string) ? value as Cause : 'unknown';
// A kind added later is still listed and can still be paused.
const action = (value: unknown): Action => actions.includes(value as string) ? value as Action : 'unknown';
const maybeAction = (value: unknown) => value === null || value === undefined ? null : action(value);

export function parseRun(value: unknown): Run {
  need(isRecord(value));
  const f = value.forwards;
  return { id: text(value.id), at: date(value.at), completedAt: maybeDate(value.completedAt),
    status: one(value.status, ['done', 'partial', 'failed', 'running']),
    action: maybeAction(value.action), matched: count(value.matched), done: count(value.done), queued: count(value.queued), failed: count(value.failed),
    cause: cause(value.cause),
    forwards: isRecord(f) ? Object.fromEntries(states.map(key => [key, count(f[key])])) as Forwards : null };
}

export function parseAutomation(value: unknown): Automation {
  need(isRecord(value) && isRecord(value.mailbox) && Array.isArray(value.targets));
  const { mailbox, paused } = value;
  return {
    id: text(value.id), name: text(value.name),
    action: action(value.action), targets: value.targets.map(text), version: text(value.version),
    withoutApproval: typeof value.withoutApproval === 'boolean' ? value.withoutApproval : null,
    state: one(value.state, ['on', 'off', 'stopped']), failing: value.failing === true, cause: cause(value.cause), failures: count(value.failures),
    mailbox: { id: text(mailbox.id), email: text(mailbox.email), name: words(mailbox.name), canReconnect: mailbox.canReconnect === true,
      state: one(mailbox.state, ['ok', 'reconnect_required', 'unavailable', 'parked']) },
    running: value.running === true,
    paused: isRecord(paused) ? { reason: one(paused.reason, ['plan', 'parked']), until: maybeDate(paused.until) } : null,
    waiting: count(value.waiting), catchUp: one(value.catchUp, ['missed', 'all', 'new']),
    intervalMinutes: count(value.intervalMinutes), nextCheckAt: maybeDate(value.nextCheckAt), lastCheckAt: maybeDate(value.lastCheckAt),
    stoppedAt: maybeDate(value.stoppedAt), result: value.result === null || value.result === undefined ? null : parseRun(value.result),
  };
}

export function parseDetail(value: unknown): Detail {
  need(isRecord(value) && Array.isArray(value.filter));
  return { ...parseAutomation(value),
    filter: value.filter.map(item => {
      need(isRecord(item) && (typeof item.value === 'string' || typeof item.value === 'boolean'));
      return { field: text(item.field), value: item.value };
    }) };
}

export function parseItem(value: unknown): Item {
  need(isRecord(value));
  return { id: text(value.id), subject: words(value.subject), sender: words(value.sender),
    outcome: one(value.outcome, ['done', 'queued', 'failed', 'skipped']), action: maybeAction(value.action),
    forward: value.forward === null || value.forward === undefined ? null : one(value.forward, [...states, 'closed'] as const),
    withoutApproval: value.withoutApproval === true };
}

export type Page = { runs: Run[]; next: string | null };
export function parsePage(value: Record<string, unknown>): Page {
  need(Array.isArray(value.runs));
  return { runs: value.runs.map(parseRun), next: maybeDate(value.next) };
}

/** Every reply names the workspace it is about. One for another workspace is
 * the account having moved on, never something to show. */
export function parseReply(value: unknown, workspaceId: string) {
  need(isRecord(value) && value.workspaceId === workspaceId && typeof value.canManage === 'boolean');
  return value as Record<string, unknown> & { canManage: boolean };
}
export function parseList(value: unknown) {
  need(Array.isArray(value));
  return value.map(parseAutomation);
}
export const parseOutcome = (value: unknown): Outcome =>
  one(value, ['saved', 'running', 'key_missing_scope', 'invalid', 'changed', 'gone']);
