import type { AppData } from '../settings/contract.ts';

const day = 86_400_000;

// Counted on this phone only, for whoever uses it. No account, mailbox or
// request identifiers, and nothing here ever leaves the device.
export type History = {
  days: number; lastDay: string; approvals: number;
  asked: number[]; version?: string; support?: number;
};
export type Limits = { days: number; approvals: number; gap: number; perYear: number; perVersion: boolean };

// Web approvals over 90 days: most people decided on a single day. Those who
// reached a third active day and five approvals did so about a week in.
// Apple shows at most three prompts a year. Stay below that.
export const limits: Limits = { days: 3, approvals: 5, gap: 120 * day, perYear: 2, perVersion: true };
export const testLimits: Limits = { days: 1, approvals: 1, gap: 0, perYear: Infinity, perVersion: false };
export const supportQuiet = 14 * day;
const failureQuiet = day;

export type Moment = {
  customer: boolean; // A real account on live mail, not a fixture or one of ours.
  cleared: boolean; // Their own approval just emptied Attention.
  trouble: boolean; // Anything went wrong, or they signed in, since the app opened.
  healthy: boolean; // Every mailbox works and nothing failed lately.
  free: boolean; // Attention is in front with nothing over it.
  relocks: boolean; // The prompt itself would bring up the app lock.
  version?: string;
};
export type Block = 'account' | 'moment' | 'trouble' | 'health' | 'covered' | 'lock' |
  'days' | 'approvals' | 'support' | 'version' | 'cooldown' | 'year';

export const blank = (): History => ({ days: 0, lastDay: '', approvals: 0, asked: [] });

// The first reason not to ask, or undefined when this is the time.
export function blocked(history: History, moment: Moment, now: number, rule = limits): Block | undefined {
  if (!moment.customer) return 'account';
  if (!moment.cleared) return 'moment';
  if (moment.trouble) return 'trouble';
  if (!moment.healthy) return 'health';
  if (!moment.free) return 'covered';
  if (moment.relocks) return 'lock';
  if (history.days < rule.days) return 'days';
  if (history.approvals < rule.approvals) return 'approvals';
  if (history.support !== undefined && now - history.support < supportQuiet) return 'support';
  if (rule.perVersion && (!moment.version || moment.version === history.version)) return 'version';
  // A clock set back leaves a time in the future. That still counts as recent.
  if (history.asked.some(at => now - at < rule.gap)) return 'cooldown';
  if (history.asked.filter(at => now - at < 365 * day).length >= rule.perYear) return 'year';
}

export function countApproval(history: History, today: string): History {
  const next = { ...history, approvals: history.approvals + 1 };
  return today === history.lastDay ? next : { ...next, days: history.days + 1, lastDay: today };
}

export function countAsk(history: History, now: number, version?: string): History {
  return { ...history, version, asked: [...history.asked.filter(at => now - at < 365 * day), now] };
}

export function decode(value: string | null): History {
  try {
    const { days, lastDay, approvals, asked, version, support } = JSON.parse(value ?? '');
    const count = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
    if (!count(days) || !count(approvals) || typeof lastDay !== 'string' || !Array.isArray(asked) || !asked.every(count)) return blank();
    return { days, lastDay, approvals, asked,
      ...(typeof version === 'string' ? { version } : {}), ...(count(support) ? { support } : {}) };
  } catch {
    return blank();
  }
}

export function ours(email: string) {
  return /@mcpemails\.(com|dev)$/i.test(email.trim());
}

export function healthy(data: Pick<AppData, 'mailboxes' | 'attention' | 'activity'>, now: number) {
  return data.mailboxes.length > 0 && !data.attention.length &&
    data.mailboxes.every(box => box.status === 'active' && !box.connection) &&
    !data.activity?.some(entry => entry.status === 'failed' && now - Date.parse(entry.updatedAt) < failureQuiet);
}
