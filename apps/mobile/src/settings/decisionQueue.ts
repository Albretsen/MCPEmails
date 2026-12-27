import { reasonOf, unconfirmed } from '../activity/timeline.ts';
import { AccountAccessLost, hasStatus, NotAsked, WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { Options } from '../auth/fixtureClient.ts';
import { moment } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { copyRequest, mailScope } from '../ui/receipt.ts';
import type { Ended, Undo } from '../ui/undo.ts';
import { sameRequest, type DraftCheck } from './approval.ts';
import { batchChange, batchSize, decidedText, isOver, outcomeOf, refused, troubleText, type Decision, type Outcome } from './batch.ts';
import { createSettingsClient } from './client.ts';
import type { ActivityEntry, AppData, AttentionItem, Mailbox } from './contract.ts';
import { lasting, sessionRequest } from './workspace.ts';

type Request = <T>(path: string, options?: Options) => Promise<T>;
/** Whose requests these are. An answer about anybody else, or another workspace, is never used. */
export type Owner = { request: Request; userId: string; workspaceId: string };
export type Order = {
  owner: Owner; action: Decision;
  /** Exactly the versions the person saw. */
  items: AttentionItem[];
  /** The test server: an approval sends nothing. */
  noDelivery: boolean;
  /** Asked with the button of a notification. */
  choice?: boolean;
  /** Whether the inbox still holds these words, when that was still being looked up at the tap. */
  check?: Promise<DraftCheck | undefined>;
  /** The request with the number the server has for it, once it has the words that were edited here. Nothing: it didn't
   * take them, or they were edited again. */
  arrived?: (item: AttentionItem) => Promise<AttentionItem | undefined>;
  /** Belongs to the approval and is done with it, once the server has agreed. What it says joins the card. */
  then?: () => Promise<Ended>;
  /** A real account, not a sample. */
  live?: boolean;
};
/** What a tap on a card opens: the request that still waits, or what became of the email. */
export type Target = { item: AttentionItem } | { entry: ActivityEntry };
export type Screen = {
  owner: Owner;
  open: (target: Target) => void;
  /** Read the account again: something was decided, or came back. */
  refresh: () => void;
};

type Ports = {
  undo: Undo;
  disconnected?: () => Promise<boolean>;
  /** The server agreed. `shown`: the card is still up. `empty`: nothing else waits. */
  agreed: (order: Order, now: { shown: boolean; empty: boolean }) => void;
  /** Something came back, or wasn't sent. */
  trouble: () => void;
  clock?: { now: () => number; set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void };
};

/** How long a decision is tried without an answer, and how long its email is followed. */
export const patience = 10 * 60_000;
/** Told a little before the request runs out, so that it still counts. */
const margin = 2000;
const real = { now: Date.now, set: setTimeout as (run: () => void, ms: number) => unknown,
  clear: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>) };

/** How far a decision has come: it was made here, the server is being asked, or it has agreed. */
const steps = ['made', 'asked', 'agreed'] as const;
type Step = typeof steps[number];

const keyOf = ({ id, createdAt, mailboxId }: Pick<AttentionItem, 'id' | 'createdAt' | 'mailboxId'>) => JSON.stringify([id, createdAt, mailboxId]);
const sameOwner = (a: Owner, b: Owner) => sessionRequest(a.request) === sessionRequest(b.request) &&
  a.userId === b.userId && a.workspaceId === b.workspaceId;

/** One that may have been sent never says that it wasn't. */
const unsent = (row: ActivityEntry) => [unconfirmed(row) ? '' : t('Not sent'), reasonOf(row)].filter(Boolean).join('\n');

/**
 * Every decision, from the tap until the email is out. It lives outside the screens: a page that closes, a lock or
 * another workspace doesn't stop it.
 *
 * The request leaves every list at the tap and stays out, whatever a later answer still lists, until the server has
 * refused it or the person takes the decision back. The server is told when it can no longer be undone: one decision
 * after another, always with the exact version that was on screen. Asking twice is safe, because the server accepts a
 * version only once, but an answer that never came is first looked up.
 */
export function createDecisions({ undo, disconnected, agreed, trouble, clock = real }: Ports) {
  /** What was decided here. Per account: a rebuilt sample starts afresh. */
  let decided = new WeakMap<Request, Map<string, Step>>();
  const shown = new WeakMap<AppData, Record<string, { rows: string; data: AppData }>>();
  const listeners = new Set<(latest?: AppData) => void>();
  const screens = new Set<Screen>();
  const followed = new Set<{ owner: Owner; look: (data?: AppData) => void }>();
  let line: Promise<unknown> = Promise.resolve();
  let visit = 0;
  let wake: (() => void) | undefined;
  const waits = new Set<AbortController>();

  function marks(request: Request) {
    const account = sessionRequest(request);
    if (!decided.has(account)) decided.set(account, new Map());
    return decided.get(account)!;
  }
  const changed = (latest?: AppData) => listeners.forEach(notify => notify(latest));
  const screenOf = (owner: Owner) => [...screens].find(screen => sameOwner(screen.owner, owner));
  /** Behind the app lock there are no pages, so the tap looks for them. Those of another workspace are no use to it. */
  const opens = (owner: Owner, target: Target) => screenOf(owner) || !screens.size ? () => screenOf(owner)?.open(target) : undefined;

  /** The account without what was decided here and has come this far. */
  function without(request: Request, data: AppData | undefined, step: Step) {
    const rows = marks(request);
    if (!data || !rows.size) return data;
    const left = data.attention.filter(row => row.kind !== 'approval' || steps.indexOf(rows.get(keyOf(row))!) < steps.indexOf(step));
    if (left.length === data.attention.length) return data;
    // The same object while nothing changes, so that nothing is drawn again.
    const known = shown.get(data) ?? {};
    const ids = JSON.stringify(left.map(row => row.id));
    if (known[step]?.rows !== ids) shown.set(data, { ...known, [step]: { rows: ids, data: { ...data, attention: left } } });
    return shown.get(data)![step].data;
  }

  /** A transport that ignores the signal doesn't hold up the rest. */
  async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController();
    const timer = clock.set(() => controller.abort(), ms);
    waits.add(controller);
    const late = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('No answer'))));
    try { return await Promise.race([run(controller.signal), late]); }
    finally { clock.clear(timer); waits.delete(controller); }
  }
  const pause = (ms: number) => new Promise<void>(resolve => {
    const done = () => { clock.clear(timer); wake = undefined; resolve(); };
    const timer = clock.set(done, ms);
    wake = done;
  });

  /** Tells the server, for as long as it takes. Nothing: the account is gone. `lost`: only the account can say what became of them. */
  async function tell({ owner, action, items }: Order, lost: AttentionItem[], since: number, current: () => boolean): Promise<{ outcomes: Outcome[]; latest?: AppData } | undefined> {
    const outcomes = new Map<string, Outcome>();
    /** Asked without a clear answer: it may have arrived, so it is looked up before it is asked again. */
    const unsure = new Set(lost);
    const client = createSettingsClient(lasting(owner.request, owner));
    const left = () => items.filter(item => !outcomes.has(item.id));
    const doubt = () => left().some(item => unsure.has(item));
    const lists = (data: AppData, item: AttentionItem) => data.attention.some(row => sameRequest(row, item));
    let latest: AppData | undefined;
    const rows = marks(owner.request);
    const mark = (items: AttentionItem[], step: Step) => { items.forEach(item => rows.set(keyOf(item), step)); changed(); };

    function read(data: AppData) {
      if (data.user.id !== owner.userId || data.workspaceId !== owner.workspaceId) throw new WorkspaceUnavailable(owner.workspaceId);
      return latest = data;
    }
    /** What the account itself shows. */
    function settle(data: AppData) {
      for (const item of left()) {
        const outcome = outcomeOf(data, action, item);
        if (outcome === 'unknown') { unsure.add(item); continue; }
        unsure.delete(item);
        if (outcome) outcomes.set(item.id, outcome);
      }
    }
    const look = async () => settle(read(await within(12_000, signal => client.load(signal))));
    async function ask() {
      const open = left().filter(item => !unsure.has(item));
      if (!open.length || !current()) return;
      open.forEach(item => unsure.add(item));
      mark(open, 'asked');
      try {
        if (items.length > 1) {
          const data = read(await within(35_000 * Math.ceil(open.length / batchSize), signal => client.decideAll(batchChange(open, action), results => {
            // Already handled can be this same decision, from a try whose answer was lost. One that failed is asked again.
            results.forEach((outcome, id) => { if (!['handled', 'failed', 'unknown'].includes(outcome)) outcomes.set(id, outcome); });
          }, signal)));
          for (const item of items) if (outcomes.get(item.id) === 'done' && lists(data, item)) outcomes.delete(item.id);
          return settle(data);
        }
        const [{ id, mailboxId, createdAt, revision }] = open;
        const data = read(await within(35_000, signal => client.changeApproval({ id, mailboxId, createdAt, revision, action }, signal)));
        if (!lists(data, open[0])) outcomes.set(id, 'done');
      } catch (error) {
        // Nothing left the phone.
        if (error instanceof NotAsked) open.forEach(item => unsure.delete(item));
        if (items.length > 1 || error instanceof AccountAccessLost || !hasStatus(error)) throw error;
        // Refused with a reason, or no longer waiting: then the account says why.
        const reason = refused(error);
        if (reason) outcomes.set(open[0].id, reason);
        else if (error.status !== 409) throw error;
      } finally {
        mark(left(), 'made');
      }
    }

    // `answers`: how often the server was there and it still wasn't settled. Without one, the connection is missing.
    for (let answers = 0, wait = 1500; current(); wait = Math.min(wait * 2, 30_000)) {
      let answered = false;
      try {
        if (doubt()) { await look(); answered = doubt(); }
        if (left().length && clock.now() - since < patience) {
          await ask();
          answered = true;
          if (doubt()) await look();
        }
      } catch (error) {
        if (error instanceof AccountAccessLost || error instanceof WorkspaceUnavailable) left().forEach(item => outcomes.set(item.id, 'not_allowed'));
        answered ||= hasStatus(error);
      }
      if (!left().length || !current()) break;
      if (answered) answers++;
      const rest = patience - (clock.now() - since);
      if (rest <= 0 || answers >= 3) {
        if (doubt()) await look().catch(() => {});
        left().forEach(item => outcomes.set(item.id, unsure.has(item) ? 'unknown' : answers >= 3 ? 'failed' : 'connection'));
        break;
      }
      await pause(Math.min(wait, rest));
    }
    return current() ? { outcomes: items.map(item => outcomes.get(item.id)!), latest } : undefined;
  }

  /** How an approved email ended. Nothing yet: it is still on its way. */
  function delivery(item: AttentionItem, data: AppData): { sent: true } | { later: string } | { failed: ActivityEntry } | { over: true } | undefined {
    if (item.draft?.sendAt) return { later: item.draft.sendAt };
    if (!data.activity) return { over: true };
    const row = data.activity.find(entry => entry.kind === 'send' && entry.approvalId === item.id);
    switch (row?.status) {
      case 'sent': return { sent: true };
      case 'failed': return { failed: row };
      case 'cancelled': return { over: true };
      // Queued for later, for example by a sending limit.
      case 'scheduled': return row.sendAt && Date.parse(row.sendAt) > clock.now() + 60_000 ? { later: row.sendAt } : undefined;
      default: return undefined;
    }
  }

  /** Approval is immediate. Only confirmed delivery can say "Sent". */
  function follow({ owner, items }: Order, first: AppData | undefined) {
    return new Promise<Ended | void>(resolve => {
      const timer = clock.set(() => finish(), patience);
      function finish(ended?: Ended) {
        clock.clear(timer);
        followed.delete(entry);
        resolve(ended);
      }
      const entry = { owner, look(data?: AppData) {
        if (!data) return finish();
        const ends = items.map(item => delivery(item, data));
        if (ends.some(end => !end)) return;
        const sent = ends.filter(end => 'sent' in end!).length;
        const later = ends.flatMap(end => 'later' in end! ? [end.later] : []);
        const failed = ends.flatMap(end => 'failed' in end! ? [end.failed] : []);
        if (failed.length) trouble();
        const open = failed.length === 1 ? opens(owner, { entry: failed[0] }) : undefined;
        if (items.length === 1) return finish(failed.length ? { message: unsent(failed[0]), failed: true, open }
          : later.length ? { message: t('Scheduled for {time}', { time: moment(later[0], new Date(), true) }) } : sent ? { message: t('Sent') } : undefined);
        const message = [sent && t('{count} sent', { count: sent }), later.length && t('{count} scheduled', { count: later.length }),
          failed.length && t('{count} not sent', { count: failed.length })].filter(Boolean).join(' · ');
        finish(message ? { message, failed: !!failed.length, open } : undefined);
      } };
      followed.add(entry);
      if (first) entry.look(first);
    });
  }

  async function carryOut(order: Order, id: number, offline: Promise<boolean> | undefined, told: () => void): Promise<Ended | void> {
    const { owner, action, items, noDelivery } = order;
    const now = visit;
    const since = clock.now();
    const { arrived } = order;
    const there = arrived ? await within(patience, () => Promise.all(items.map(arrived))).catch(() => undefined) : items;
    if (now !== visit) return;
    const turn = line.then(async (): ReturnType<typeof tell> => {
      if (!there || (offline && await offline)) return { outcomes: items.map(() => 'connection') };
      // Another version is refused by the server. A check that fails is no answer: the send compares again.
      const found = action === 'approve' ? await order.check?.catch(() => undefined) : undefined;
      if (found === 'gone' || found === 'blocked') return { outcomes: items.map(() => found) };
      // The number of words that never arrived is only known here, so the account says that they changed.
      return tell({ ...order, items: items.map((item, i) => there[i] ?? item) }, items.filter((_, i) => !there[i]), since, () => now === visit);
    });
    line = turn.catch(() => {});
    const result = await turn;
    if (!result || now !== visit) return;
    // Rejected too late is still gone, which is what the person wanted.
    const outcomes = result.outcomes.map(outcome => action === 'reject' && outcome === 'expired' ? 'done' : outcome);
    const rows = marks(owner.request);
    items.forEach((item, i) => { if (outcomes[i] === 'done') rows.set(keyOf(item), 'agreed'); else rows.delete(keyOf(item)); });
    changed(result.latest);
    screenOf(owner)?.refresh();
    const back = items.filter((_, i) => outcomes[i] !== 'done');
    if (back.length) {
      trouble();
      told();
      return { message: troubleText(action, outcomes), failed: true, open: back.length === 1 ? opens(owner, { item: back[0] }) : undefined };
    }
    // Looked up late, the answer can already show that an email wasn't sent. The card says that next.
    const { latest } = result;
    const good = noDelivery || !latest || !items.some(item => 'failed' in (delivery(item, latest) ?? {}));
    agreed(order, { shown: good && undo.get()?.id === id, empty: !without(owner.request, latest, 'made')?.attention.length });
    const more = await order.then?.();
    told();
    if (now !== visit) return;
    if (more?.failed) { trouble(); return more; }
    if (action === 'reject') return;
    const ended = noDelivery ? { message: t('Staging · No email will be sent') } : await follow(order, latest);
    return ended && more && !ended.failed ? { ...ended, message: ended.message + ' · ' + more.message } : ended;
  }

  return {
    /** False: nothing here can be decided any more. Otherwise it is out of every list, and Undo is up. */
    decide(order: Order, mailboxes: readonly Pick<Mailbox, 'id' | 'email'>[] = []): boolean {
      const rows = marks(order.owner.request);
      const items = order.items.filter(item => !rows.has(keyOf(item)) && !isOver(item, clock.now()));
      if (!items.length) return false;
      const put = (back: boolean) => {
        items.forEach(item => back ? rows.delete(keyOf(item)) : rows.set(keyOf(item), 'made'));
        changed();
      };
      const ends = items.flatMap(item => [item.expiresAt, order.action === 'approve' ? item.draft?.sendAt : undefined])
        .flatMap(time => time ? [Date.parse(time)] : []);
      // Snapshot each sender before the list refreshes or the person switches workspaces.
      const senders = new Map(mailboxes.map(box => [box.id, box.email]));
      const copies = items.map(item => copyRequest(item, senders.get(item.mailboxId)));
      put(false);
      const offline = order.live && !order.noDelivery && order.action === 'approve' ? disconnected?.() : undefined;
      const id = undo.offer({
        blocked: offline, scope: mailScope(order.owner.userId, order.owner.workspaceId), receipt: () => copies,
        title: items.length === 1 ? items[0].subject : undefined, message: decidedText(order.action, items.length),
        quiet: order.action === 'reject', until: ends.length ? Math.min(...ends) - margin : undefined,
        undo: () => put(true),
        commit: (_, told) => carryOut({ ...order, items }, id, offline, told),
      });
      return true;
    },
    /** What the app shows: without the requests that were just decided, and with them again after Undo. */
    visible: (request: Request, data: AppData | undefined) => without(request, data, 'made'),
    /** What the phone may keep: without the requests the server has agreed to, never without one it hasn't heard of. */
    kept: (request: Request, data: AppData | undefined) => without(request, data, 'agreed'),
    /** What the phone says while the app is closed (launch/outside.ts): a request counts until the server is asked about it,
     * and again as long as that has no answer. */
    unasked: (request: Request, data: AppData | undefined) => without(request, data, 'asked'),
    /** `latest`: the account in the answer that this comes from. */
    subscribe(notify: (latest?: AppData) => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    /** The account was read. That may answer how an email ended, and the connection is there again. */
    seen(request: Request, data: AppData) {
      const owner = { request, userId: data.user.id, workspaceId: data.workspaceId };
      [...followed].forEach(entry => { if (sameOwner(entry.owner, owner)) entry.look(data); });
      wake?.();
    },
    /** The signed-in screens of one account and workspace. */
    attach(screen: Screen) { screens.add(screen); return () => { screens.delete(screen); }; },
    /** The app is in front again. */
    wake: () => wake?.(),
    /** Signed out. Nothing of that account is told, followed or said any more. */
    clear() {
      visit++;
      decided = new WeakMap();
      [...followed].forEach(entry => entry.look());
      waits.forEach(wait => wait.abort());
      wake?.();
    },
  };
}

export type DecisionQueue = ReturnType<typeof createDecisions>;
