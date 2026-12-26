import { t } from '../i18n/index.ts';
import type { Ended } from '../ui/undo.ts';
import { scoped, type Request, type Scope, type ScopedReply } from './scoped.ts';

// No-approval rules: https://mcpemails.com/dashboard/automations. The server
// decides whether one may be offered and what it covers. The app only shows
// that answer and echoes its version back after the approval.
type Condition = { field: string; value: string | boolean };
export type Offer = {
  recipients: string[]; automation: string; conditions: Condition[]; note: string; version: string; dailyLimit: number;
};
export type ApprovalKey = { id: string; mailboxId: string; createdAt: string; revision: number };
/** Only what names one version of a request, to open it or to act on it. */
export const approvalKey = ({ id, mailboxId, createdAt, revision }: ApprovalKey): ApprovalKey => ({ id, mailboxId, createdAt, revision });
export type Rule = {
  id: string; version: string; name: string; recipients: string[];
  allAutomations: boolean; automations: { name: string; changed: boolean }[]; otherAutomations: number;
  allInboxes: boolean; inboxes: string[]; otherInboxes: number;
  dailyLimit: number; usedToday: number; verifiedOnly: boolean; state: 'on' | 'off' | 'paused';
};
export type Rules = { canManage: boolean; pausedAll: boolean; rules: Rule[] };
export type RuleAction = 'pause' | 'resume' | 'remove';

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;

const phrases: Record<string, (value: string) => string> = {
  from: value => t('from {value}', { value }), to: value => t('addressed to {value}', { value }),
  cc: value => t('copied to {value}', { value }), subject: value => t('with "{value}" in the subject', { value }),
  body: value => t('with "{value}" in the text', { value }), text: value => t('containing "{value}"', { value }),
  since: value => t('received on or after {value}', { value }), before: value => t('received before {value}', { value }),
};
const flags: Record<string, (on: boolean) => string> = {
  unread: on => on ? t('that is unread') : t('that is already read'),
  has_attachment: on => on ? t('with an attachment') : t('without an attachment'),
  flagged: on => on ? t('that is flagged') : t('that is not flagged'),
};
function phrase({ field, value }: Condition) {
  const known = typeof value === 'string' ? Object.hasOwn(phrases, field) : Object.hasOwn(flags, field);
  if (!known) return undefined;
  return typeof value === 'string' ? phrases[field](value) : flags[field](value);
}

// A condition this version has no words for hides the option: nobody should
// agree to something the screen cannot say.
export function readOffer(value: unknown): Offer | undefined {
  if (!record(value) || !strings(value.recipients) || !value.recipients.length || typeof value.automation !== 'string' ||
      !value.automation || typeof value.note !== 'string' ||
      typeof value.version !== 'string' || !value.version || !count(value.dailyLimit) || !value.dailyLimit ||
      !Array.isArray(value.conditions) || !value.conditions.length ||
      !value.conditions.every(c => record(c) && typeof c.field === 'string' &&
        (typeof c.value === 'string' || typeof c.value === 'boolean') && phrase(c as Condition))) return undefined;
  return value as Offer;
}

export function readRules(value: unknown): Rules | undefined {
  if (!record(value) || typeof value.canManage !== 'boolean' || typeof value.pausedAll !== 'boolean' ||
      !Array.isArray(value.rules) || !value.rules.every(r => record(r) && typeof r.id === 'string' && typeof r.version === 'string' &&
        typeof r.name === 'string' && strings(r.recipients) && typeof r.allAutomations === 'boolean' &&
        Array.isArray(r.automations) && r.automations.every(a => record(a) && typeof a.name === 'string' && typeof a.changed === 'boolean') &&
        typeof r.allInboxes === 'boolean' && strings(r.inboxes) && count(r.otherInboxes) && count(r.otherAutomations) && count(r.dailyLimit) &&
        count(r.usedToday) && typeof r.verifiedOnly === 'boolean' && ['on', 'off', 'paused'].includes(String(r.state)))) return undefined;
  return { canManage: value.canManage, pausedAll: value.pausedAll, rules: value.rules as Rule[] };
}

export function allowTitle({ recipients }: Offer) {
  return recipients.length > 1 ? t('Always allow these recipients') : t('Always allow this recipient');
}

/** Everything the rule covers, as shown before and at the confirmation. */
export function allowFacts(offer: Offer, mailbox: string): [string, string][] {
  return [
    [t('To'), offer.recipients.join(', ')],
    [t('Automation'), offer.automation],
    [t('Inbox'), mailbox],
    [t('Which emails'), offer.conditions.map(phrase).join(', ')],
    // On one line, so its text can't pass for a line of ours.
    ...(offer.note.trim() ? [[t('Note added'), '"' + offer.note.trim().replace(/\s+/g, ' ') + '"'] as [string, string]] : []),
    [t('Limits'), t('Up to {count} forwards a day, only from verified senders', { count: offer.dailyLimit })],
  ];
}

export function allowSummary(offer: Offer, mailbox: string) {
  return [t('From now on, nobody approves these forwards before they go out:'),
    allowFacts(offer, mailbox).map(([label, value]) => label + ': ' + value).join('\n'),
    t('Emails already received still wait for approval.'),
    t('These forwards go out without the inbox signature.'), t('You can undo this in Settings, under No-approval rules.')].join('\n\n');
}

export function ruleStatus(rule: Rule, pausedAll: boolean) {
  if (rule.state === 'off') return t('Off. Forwards wait for approval.');
  if (rule.state === 'paused') return t('Paused after repeated send failures');
  if (pausedAll) return t('All rules are paused');
  return t('On. {used} of {count} sent today', { used: rule.usedToday, count: rule.dailyLimit });
}

type Reply = ScopedReply & { offer?: unknown; result?: unknown };
export function allowClient(request: Request, { userId, workspaceId }: Scope) {
  const send = (body: object, signal: AbortSignal) => scoped<Reply>(request, { userId, workspaceId }, '/allow', body, signal);
  return {
    async offer(key: ApprovalKey, signal: AbortSignal) {
      return readOffer((await send({ action: 'offer', ...approvalKey(key) }, signal)).offer);
    },
    /** Never throws: without a clear answer the rule may or may not be live. Repeating is safe and tells. */
    async create(key: ApprovalKey, { version }: Offer, signal: AbortSignal): Promise<Outcome> {
      try {
        const { result } = await send({ action: 'create', ...approvalKey(key), version,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }, signal);
        return result === 'saved' || result === 'changed' || result === 'blocked' ? result : 'unknown';
      } catch { return 'unknown'; }
    },
    async list(signal: AbortSignal) {
      const rules = readRules(await send({ action: 'list' }, signal));
      if (!rules) throw Error('Invalid rules');
      return rules;
    },
    async change(action: RuleAction, { id, version }: Rule, signal: AbortSignal) {
      const reply = await send({ action, ruleId: id, version }, signal);
      const rules = readRules(reply);
      if (!rules) throw Error('Invalid rules');
      return { result: reply.result, rules };
    },
  };
}

export type Outcome = 'saved' | 'changed' | 'blocked' | 'unknown';
const later = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** A lost answer is asked for again. It may have saved the rule all the same, so a later refusal can't promise that it didn't. */
async function saveRule(create: () => Promise<Outcome>, pause: (ms: number) => Promise<void>): Promise<Outcome> {
  const first = await create();
  if (first !== 'unknown') return first;
  for (const ms of [2000, 4000, 8000]) {
    await pause(ms);
    const again = await create();
    if (again !== 'unknown') return again === 'saved' ? again : 'unknown';
  }
  return 'unknown';
}

/** Adds the rule after the approval it was offered with, for the card that says the email was sent. Never says what
 * future forwards do: another rule may let them through as well. `open` shows the rules, where that is true or not. */
export async function addRule(client: Pick<ReturnType<typeof allowClient>, 'create'>, key: ApprovalKey, offer: Offer,
  open: () => void, pause = later): Promise<Ended> {
  const result = await saveRule(() => client.create(key, offer, new AbortController().signal), pause);
  if (result === 'saved') return { message: t('Rule saved') };
  const [heading, reason] = result === 'unknown'
    ? [t('Couldn’t confirm the rule'), t('The email was approved. Emails like this may already be forwarded without approval, so check your rules.')]
    : [t('Couldn’t add the rule'), result === 'blocked'
      ? t('The email was approved. No-approval rules are paused, or one for this is off or needs a check.')
      : t('The email was approved. The automation, the email or your access changed.')];
  return { failed: true, message: heading + '\n' + reason, open };
}

export function changeMessage(result: unknown) {
  switch (result) {
    case 'done': return '';
    case 'changed': return t('This rule changed. Check it and try again.');
    case 'gone': return t('This rule was already removed.');
    case 'blocked': return t('This rule can’t be changed here. Edit it on the web or remove it.');
    default: return t('Couldn’t confirm the change. Check the rule and try again.');
  }
}
