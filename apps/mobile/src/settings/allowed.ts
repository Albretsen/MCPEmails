import { t } from '../i18n/index.ts';
import type { MailStatus } from '../ui/MailRow';
import type { allowClient, Rule, RuleAction, Rules } from './allow.ts';

/** What a row says below the recipients. The switch beside it already says whether it is on. */
export function ruleLine(rule: Rule, on: boolean): { detail?: string; status?: MailStatus } {
  if (on) return { detail: t('{used} of {count} sent today', { used: rule.usedToday, count: rule.dailyLimit }) };
  if (rule.state === 'paused') return { status: { text: t('Turned off because several emails couldn’t be sent'), tone: 'amber' } };
  return { detail: t('These forwards wait for approval.') };
}

/** Why a change didn't happen. Nothing to say when it did, or when there is nothing left that could still send. */
export function changeProblem(action: RuleAction, result?: unknown): string | undefined {
  if (result === 'done' || (result === 'gone' && action !== 'resume')) return undefined;
  if (result === 'gone') return t('Couldn’t turn it on. It was already removed.');
  if (result === 'changed') return t('Couldn’t turn it on. It changed in the meantime, so check it first.');
  if (result === 'blocked') return t('Couldn’t change it here. Edit it on the web, or remove it.');
  switch (action) {
    case 'pause': return t('Couldn’t turn it off. Check your connection and try again.');
    case 'resume': return t('Couldn’t turn it on. Check your connection and try again.');
    case 'remove': return t('Couldn’t remove it. Check your connection and try again.');
  }
}

const happened = (action: RuleAction, rule?: Rule) =>
  action === 'remove' ? !rule : action === 'pause' ? rule?.state !== 'on' : rule?.state === 'on';

/** Changes to the rules, one after the other. Each answer is the list that is shown next, also when the page has been left. */
export function ruleChanges(client: Pick<ReturnType<typeof allowClient>, 'change' | 'list'>, show: (rules: Rules) => void) {
  let last: Promise<unknown> = Promise.resolve();
  let made = 0;
  async function tell(action: RuleAction, rule: Rule) {
    const { signal } = new AbortController();
    try {
      const { result, rules } = await client.change(action, rule, signal);
      show(rules);
      return changeProblem(action, result);
    } catch {
      // Only the answer may have been lost. The list says what became of it.
      const rules = await client.list(signal).catch(() => undefined);
      if (!rules) return changeProblem(action);
      show(rules);
      return happened(action, rules.rules.find(({ id }) => id === rule.id)) ? undefined : changeProblem(action);
    }
  }
  return {
    /** How many there were. A list that was asked for before the latest one is old. */
    made: () => made,
    /** Once the server has answered all of them. */
    settled: () => last,
    /** Resolves with why it didn't happen, if it didn't. */
    make(action: RuleAction, rule: Rule): Promise<string | undefined> {
      made++;
      const change = last.then(() => tell(action, rule));
      last = change;
      return change;
    },
  };
}

/** Rules that were just removed. They stay away as well when the page is opened again before the server knows. */
export function createRemovals() {
  let ids: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  function put(next: Iterable<string>) {
    ids = new Set(next);
    listeners.forEach(notify => notify());
  }
  return {
    get: () => ids,
    add(id: string) { put([...ids, id]); },
    /** Taken back, or it couldn't be removed. */
    back(id: string) { put([...ids].filter(other => other !== id)); },
    clear() { put([]); },
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}
export const removals = createRemovals();
