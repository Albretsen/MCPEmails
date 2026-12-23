import { t } from '../i18n/index.ts';

// No-approval rules: https://mcpemails.com/dashboard/automations. The server
// decides whether one may be offered and what it covers. The app only shows
// that answer and echoes its version back after the approval.
type Condition = { field: string; value: string | boolean };
export type Offer = {
  recipients: string[]; automation: string; conditions: Condition[]; note: string; version: string; dailyLimit: number;
};
export type ApprovalKey = { id: string; mailboxId: string; createdAt: string; revision: number };
export type Rule = {
  id: string; version: string; name: string; recipients: string[];
  allAutomations: boolean; automations: { name: string; changed: boolean }[]; otherAutomations: number;
  allInboxes: boolean; inboxes: string[]; otherInboxes: number;
  dailyLimit: number; usedToday: number; verifiedOnly: boolean; state: 'on' | 'off' | 'paused';
};
export type Rules = { canManage: boolean; pausedAll: boolean; rules: Rule[] };
export type RuleAction = 'pause' | 'resume' | 'remove';
type Request = <T>(path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal }) => Promise<T>;
type Scope = { userId: string; workspaceId: string };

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

type Reply = { user: { id: string }; workspaceId: string; offer?: unknown; result?: unknown };
export function allowClient(request: Request, { userId, workspaceId }: Scope) {
  async function send(body: object, signal: AbortSignal) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    const timer = setTimeout(abort, 15000);
    try {
      if (signal.aborted) throw Error('Cancelled');
      const reply = await request<Reply>('/allow', { method: 'POST', body: { ...body, workspaceId }, signal: controller.signal });
      if (controller.signal.aborted || reply.user.id !== userId || reply.workspaceId !== workspaceId) throw Error('Account changed');
      return reply;
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  const only = ({ id, mailboxId, createdAt, revision }: ApprovalKey) => ({ id, mailboxId, createdAt, revision });
  return {
    async offer(key: ApprovalKey, signal: AbortSignal) {
      return readOffer((await send({ action: 'offer', ...only(key) }, signal)).offer);
    },
    /** Never throws: without a clear answer the rule may or may not be live. Repeating is safe and tells. */
    async create(key: ApprovalKey, { version }: Offer, signal: AbortSignal): Promise<Outcome> {
      try {
        const { result } = await send({ action: 'create', ...only(key), version,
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
/** Once a try had no clear answer it may have saved the rule, so a later refusal can't promise that it didn't. */
export function settled(result: Outcome, unsure: boolean): Outcome {
  return unsure && result !== 'saved' ? 'unknown' : result;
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
