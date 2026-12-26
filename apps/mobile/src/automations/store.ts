import type { Memory } from '../approval/memory.ts';
import { hasStatus, NotOurs, turnedDown } from '../auth/accountTransport.ts';
import type { Courier, Outbox } from '../storage/outbox.ts';
import { parseDetail, parseItem, parseList, parseOutcome, parsePage, parseReply, parseRun,
  type Automation, type Detail, type Item, type Outcome, type Page, type Run } from './contract.ts';

type Request = (path: string, options?: { method?: 'GET' | 'PATCH'; body?: unknown; signal?: AbortSignal }) => Promise<unknown>;
export type Opened = Page & { automation: Detail; loadingMore: boolean; moreFailed: boolean;
  /** The last read of this page failed. */
  stale: boolean };
export type Problem = { id: string; kind: Exclude<Outcome, 'saved'> | 'failed' };
export type State = {
  /** Undefined until the first read lands. */
  automations?: Automation[];
  canManage: boolean;
  refreshing: boolean;
  /** The last read of the list or of an open page failed: what is shown may be out of date. */
  stale: boolean;
  opened: Readonly<Record<string, Opened | 'gone' | 'failed' | undefined>>;
  /** Switches the server doesn’t know about yet, by automation. */
  pending: Readonly<Record<string, boolean | undefined>>;
  problem?: Problem;
};
export type AutomationStore = ReturnType<typeof createAutomations>;

const path = (id: string) => '/automations/' + encodeURIComponent(id);

/** A tapped switch. `from` is where it was, and `version` what was on screen: an automation edited since is not turned on. */
type Goal = { id: string; from: boolean; enabled: boolean; version: string };
const kind = 'automation';
const copy = 'copy/automations';
/** As many opened pages stay on the phone. */
const pages = 20;

/** What the server said last, for the moment the app opens. */
function startWith(kept: Memory): Pick<State, 'automations' | 'canManage' | 'opened'> {
  try {
    const { automations, canManage, opened } = kept.get<{ automations: unknown; canManage: unknown; opened: Record<string, Record<string, unknown>> }>(copy)!;
    return { automations: parseList(automations), canManage: canManage === true, opened: Object.fromEntries(Object.entries(opened).map(([id, page]) =>
      [id, { automation: parseDetail(page.automation), ...parsePage(page), loadingMore: false, moreFailed: false, stale: false }])) };
  } catch { return { canManage: false, opened: {} }; }
}

// One per signed-in account and workspace. The server's row is the only truth:
// a tapped switch shows its new position until the server has it, however long
// that takes, then whatever the server answered.
export function createAutomations(request: Request, workspaceId: string, { kept, outbox, timeout = 20000, again = 5000 }: {
  kept: Memory; outbox: Outbox; timeout?: number; again?: number;
}) {
  const waiting = () => Object.fromEntries(outbox.snapshot().flatMap(entry => entry.kind === kind ? [[entry.target, (entry.value as Goal).enabled]] : []));
  let state: State = { ...startWith(kept), refreshing: false, stale: false, pending: waiting() };
  let live = true;
  const listeners = new Set<() => void>();
  const set = (change: Partial<State>) => {
    if (!live) return;
    state = { ...state, ...change };
    listeners.forEach(notify => notify());
  };
  /** After an answer of the server, never after a guess. */
  function keep() {
    const { automations, canManage, opened } = state;
    if (live && automations) kept.set(copy, { automations, canManage, opened: Object.fromEntries(Object.entries(opened).flatMap(([id, page]) =>
      page && typeof page === 'object' ? [[id, { automation: page.automation, runs: page.runs, next: page.next }]] : []).slice(-pages)) });
  }
  const controllers = new Set<AbortController>();
  async function call(url: string, options?: { method: 'PATCH'; body: unknown }) {
    const controller = new AbortController();
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      return parseReply(await Promise.race([request(url, { ...options, signal: controller.signal }),
        new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Timed out'))))]), workspaceId);
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }

  // A read that overlaps a change may carry the row from before it. Each change
  // moves this on when it starts and when it ends, and such a read is repeated.
  let writes = 0;
  let writing = 0;
  let settled: Promise<void> = Promise.resolve();
  let settle = () => {};
  function begin() {
    writes++;
    if (!writing++) settled = new Promise(resolve => { settle = resolve; });
  }
  function end() {
    writes++;
    if (!--writing) settle();
  }
  async function read(url: string) {
    while (live) {
      await settled;
      const before = writes;
      const reply = await call(url);
      if (before === writes) return reply;
    }
    throw new Error('Closed');
  }

  /** A row from the server, into the list and its open page. */
  function apply(id: string, row: Automation | Detail | null, page?: Page) {
    const old = state.opened[id];
    const opened = !row ? 'gone' as const
      : page && 'filter' in row ? { automation: row, ...page, loadingMore: false, moreFailed: false, stale: false }
        : old && typeof old === 'object' ? { ...old, automation: { ...old.automation, ...row } } : old;
    set({ automations: row ? state.automations?.map(item => item.id === id ? { ...item, ...row } : item) : state.automations?.filter(item => item.id !== id),
      opened: { ...state.opened, [id]: opened } });
    keep();
  }

  // A failed read is tried again by itself, less and less often, until all of
  // it has succeeded. The phone tells nobody when its connection is back.
  const behind = new Set<string>();
  let listBehind = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  function later() {
    if (!live || retry || !again) return;
    retry = setTimeout(() => {
      retry = undefined;
      behind.forEach(id => void open(id));
      void refresh();
    }, Math.min(30000, again * 2 ** failures++));
  }

  let reading: Promise<void> | undefined;
  function refresh() {
    return reading ??= (async () => {
      set({ refreshing: true });
      try {
        const reply = await read('/automations');
        const automations = parseList(reply.automations);
        const opened = { ...state.opened };
        for (const [id, page] of Object.entries(opened)) {
          if (!page || typeof page !== 'object') continue;
          const row = automations.find(item => item.id === id);
          opened[id] = row ? { ...page, automation: { ...page.automation, ...row } } : 'gone';
        }
        // There is a connection again.
        if (listBehind) outbox.poke();
        listBehind = false;
        set({ automations, opened, canManage: reply.canManage, stale: behind.size > 0 });
        keep();
        if (!behind.size) failures = 0;
      } catch { listBehind = true; set({ stale: true }); later(); }
      finally { reading = undefined; set({ refreshing: false }); }
    })();
  }

  const opening = new Map<string, Promise<void>>();
  function open(id: string) {
    const current = opening.get(id);
    if (current) return current;
    const work = (async () => {
      try {
        const reply = await read(path(id));
        behind.delete(id);
        // This page says nothing about a list that could not be read.
        set({ canManage: reply.canManage, stale: listBehind || behind.size > 0 });
        if (reply.automation === null) apply(id, null);
        else apply(id, parseDetail(reply.automation), parsePage(reply));
      } catch {
        // Keep what is on screen, marked as possibly out of date.
        const old = state.opened[id];
        if (typeof old === 'object') set({ stale: true, opened: { ...state.opened, [id]: { ...old, stale: true } } });
        else set({ opened: { ...state.opened, [id]: 'failed' } });
        behind.add(id);
        later();
      } finally { opening.delete(id); }
    })();
    opening.set(id, work);
    return work;
  }

  async function more(id: string) {
    const page = state.opened[id];
    if (!page || typeof page !== 'object' || !page.next || page.loadingMore) return;
    const from = page.next;
    const update = (change: (old: Opened) => Partial<Opened>) => {
      const old = state.opened[id];
      if (old && typeof old === 'object') set({ opened: { ...state.opened, [id]: { ...old, ...change(old) } } });
    };
    update(() => ({ loadingMore: true, moreFailed: false }));
    try {
      const older = parsePage(await call(path(id) + '/runs?before=' + encodeURIComponent(from)));
      // A refresh in between started the list over: the older page no longer follows it.
      update(old => old.next !== from ? { loadingMore: false } : { loadingMore: false, next: older.next,
        runs: [...old.runs, ...older.runs.filter(run => !old.runs.some(item => item.id === run.id))] });
    } catch { update(() => ({ loadingMore: false, moreFailed: true })); }
  }

  async function run(id: string, runId: string): Promise<{ run: Run; items: Item[] } | null> {
    const reply = await call(path(id) + '/runs/' + encodeURIComponent(runId));
    if (reply.run === null) return null;
    if (!Array.isArray(reply.items)) throw new Error('Unreadable run');
    return { run: parseRun(reply.run), items: reply.items.map(parseItem) };
  }

  const known = (id: string): Automation | undefined => {
    const page = state.opened[id];
    return state.automations?.find(item => item.id === id) ?? (page && typeof page === 'object' ? page.automation : undefined);
  };

  /** One change at a time. Taps while it is on its way only move the goal, so an earlier answer can never land after a
   * later one. Without an answer it goes again later, also after the app was closed: asking twice changes nothing. */
  const courier: Courier<Goal, boolean, Problem['kind']> = {
    async deliver(goal) {
      const { id, from } = goal;
      // Tapped twice. Nothing changed.
      if (from === goal.enabled) return { done: from };
      // Tapped again since this one got no answer: only the last tap is asked for. An automation that is on starts at once.
      const { enabled, version } = outbox.find<Goal>(kind, id)!;
      begin();
      try {
        const reply = await call(path(id), { method: 'PATCH', body: enabled ? { enabled, version, workspaceId } : { enabled, workspaceId } });
        const outcome = parseOutcome(reply.outcome);
        const result = reply.automation === null ? null : parseDetail(reply.automation);
        set({ canManage: reply.canManage });
        apply(id, result);
        if (outcome !== 'saved' || !result) return { refused: outcome === 'saved' ? 'gone' : outcome };
        return (result.state === 'on') === enabled ? { done: enabled } : { refused: 'changed' };
      } catch (error) {
        return turnedDown(error) ? { refused: 'failed' } : hasStatus(error) || error instanceof NotOurs ? 'failed' : 'later';
      } finally { end(); }
    },
    merge: (first, second) => ({ ...second, from: first.from }),
    after: (goal, from) => ({ ...goal, from }),
    back({ id }, kind = 'failed') {
      set({ problem: { id, kind } });
      // It may have been saved with only the answer lost. Ask, never assume.
      if (kind === 'failed') { void refresh(); if (state.opened[id]) void open(id); }
    },
  };
  function turn(id: string, enabled: boolean, version = known(id)?.version ?? '') {
    const row = known(id);
    if (!live || !row || !state.canManage) return;
    const from = state.pending[id] ?? row.state === 'on';
    if (from === enabled) return;
    set({ problem: undefined });
    outbox.put(kind, id, { id, from, enabled, version } satisfies Goal);
  }
  let leave: (() => void)[] = [];

  return {
    get: () => state,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    refresh, open, more, run, turn, known,
    dismiss(problem: Problem) { if (state.problem === problem) set({ problem: undefined }); },
    /** React may mount the same store twice in development. */
    start() {
      live = true;
      leave = [outbox.subscribe(() => set({ pending: waiting() })), outbox.courier(kind, courier)];
    },
    stop() {
      live = false;
      leave.forEach(run => run());
      clearTimeout(retry);
      retry = undefined;
      settle();
      controllers.forEach(controller => controller.abort());
    },
  };
}

/** As its switch stands, which the server may not know about yet. */
export const asSwitched = <Row extends Automation>(row: Row, on = row.state === 'on'): Row =>
  on === (row.state === 'on') ? row : { ...row, state: on ? 'on' : 'off' };

/** What a person has to act on. The tab badge counts exactly these rows. */
export function needsFix(row: Automation) {
  return row.state === 'stopped' || (row.state === 'on' && !row.paused &&
    (row.mailbox.state === 'reconnect_required' || row.mailbox.state === 'unavailable'));
}
