import { t } from '../i18n/index.ts';
import type { MailStatus } from '../ui/MailRow';
import type { Undo } from '../ui/undo.ts';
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

/** How a change ended: why it didn't happen, if it didn't, and the rule as the server has it now. */
type Ending = { problem?: string; result?: unknown; rule: Rule };

/** Changes to the rules, one after the other, also when the page has been left. */
export function ruleChanges(client: Pick<ReturnType<typeof allowClient>, 'change' | 'list'>) {
  let last: Promise<unknown> = Promise.resolve();
  let moves = 0;
  const pages = new Set<(rules: Rules) => void>();
  async function tell(action: RuleAction, rule: Rule): Promise<Ending> {
    const { signal } = new AbortController();
    function answered(rules: Rules) {
      pages.forEach(show => show(rules));
      return rules.rules.find(({ id }) => id === rule.id);
    }
    try {
      const { result, rules } = await client.change(action, rule, signal);
      return { problem: changeProblem(action, result), result, rule: answered(rules) ?? rule };
    } catch {
      // Only the answer may have been lost. The list says what became of it.
      const rules = await client.list(signal).catch(() => undefined);
      if (rules) {
        const now = answered(rules);
        return { problem: happened(action, now) ? undefined : changeProblem(action), rule: now ?? rule };
      }
      // Undo of a removal that never got an answer either: as far as anyone knows it was on all the time.
      return { problem: action === 'resume' && rule.state === 'on' ? undefined : changeProblem(action), rule };
    }
  }
  return {
    /** A page that is open. Each answer is the list it shows next, also for a change made before it was opened. */
    attach(page: (rules: Rules) => void) {
      pages.add(page);
      return () => { pages.delete(page); };
    },
    /** Goes up with every change and every answer. A list that was asked for before the latest one may be old. */
    moves: () => moves,
    /** Once the server has answered all of them. */
    settled: () => last,
    /** `rule`: with the version it has when its turn comes. */
    make(action: RuleAction, rule: Rule | Promise<Rule>): Promise<Ending> {
      moves++;
      const change = last.then(async () => tell(action, await rule)).finally(() => { moves++; });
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

/** Removes a rule so that nothing goes out because of it from the tap on: it is turned off at once, and removed when
 * nobody can take that back any more. If the app is closed in between, it is still there, turned off.
 * `on`: as its switch stands. `again`: turns it on after Undo, as it was a moment ago. */
export function removeRule(rule: Rule, on: boolean, { title, changes, undo, again }: {
  title: string; changes: Pick<ReturnType<typeof ruleChanges>, 'make'>; undo: Undo; again: (now: Promise<Rule>) => void;
}) {
  const stopping: Promise<Ending> = on || rule.state === 'on' ? changes.make('pause', rule) : Promise.resolve({ rule });
  const now = stopping.then(({ rule }) => rule);
  // The server can't turn every rule off, such as one with an inbox that is gone. Removing always works.
  const stopped = stopping.then(({ problem, result }) => !problem ? 'off' : result === 'blocked' ? 'stuck' : 'on');
  const problem = { title, message: changeProblem('remove')!, failed: true, about: rule.id };
  const back = () => removals.back(rule.id);
  let failed = false;
  removals.add(rule.id);
  const card = undo.offer({ title, message: t('Removed'), about: rule.id,
    undo() {
      back();
      if (on && !failed) again(now);
    },
    commit: async () => {
      if (await stopped !== 'on' && !(await changes.make('remove', now)).problem) return;
      back();
      return problem;
    } });
  void stopped.then(state => {
    if (state === 'off') return;
    // Nothing would stop it while Undo is offered.
    if (state === 'stuck') return void undo.dismiss(card);
    failed = true;
    if (undo.undo(card)) undo.tell(problem);
  });
}
