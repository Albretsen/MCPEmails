import { addresses } from '../approval/addressUtils.ts';
import type { Memory } from '../approval/memory.ts';
import { hasStatus, NotAsked, turnedDown, WorkspaceUnavailable } from '../auth/accountTransport.ts';
import { filesOf, type OnBytes } from '../files/server.ts';
import { readFormatted } from '../message/formatted.ts';
import { realTime } from '../ui/undo.ts';
import { parseAhead, parseDiscarded, parseListing, parseOpened, parseReading, parseReply, parseSaving, parseSending,
  type Cause, type Discarded, type Failed, type Listed, type Opened, type Reading, type Ref, type Saving, type Sending } from './contract.ts';

/**
 * Why a send that was turned away before the mailbox was asked certainly didn't happen.
 * Undefined for everything else, because that email may have been sent.
 */
function turnedAway(error: unknown): Cause | undefined {
  if (error instanceof NotAsked) return error.offline ? 'offline' : 'our_side';
  if (error instanceof WorkspaceUnavailable) return 'access';
  if (!hasStatus(error) || error.status < 400 || error.status >= 500 || error.status === 408) return;
  return error.status === 429 ? 'too_fast' : [401, 403, 409].includes(error.status) ? 'access' : 'our_side';
}

/** Why a text wasn't saved. `refused`: this person can't change anything in the workspace any more. Only without an
 * answer, or with one that decides nothing, does saving it again help. `cause`: nobody was asked, so it certainly isn't there. */
function notSaved(error: unknown): Saving | { status: 'turned_down' } | { status: 'failed'; reason: 'unavailable'; cause: Cause } {
  if (error instanceof WorkspaceUnavailable || (hasStatus(error) && (error.status === 403 || error.status === 409))) return { status: 'refused' };
  if (turnedDown(error)) return { status: 'turned_down' };
  const cause = turnedAway(error);
  return { status: 'failed', reason: 'unavailable', ...(cause && { cause }) };
}

export type Request = (path: string, options?: { method?: 'POST'; body?: unknown; signal?: AbortSignal; onBytes?: OnBytes;
  /** Something this person did while the app was open. It may still be told right after the app was left. */
  decidedBy?: string }) => Promise<unknown>;
export type Item = Listed | Opened;
export type State = {
  /** Undefined while there is nothing to show: the phone has none for this search, and the mailboxes haven't answered. */
  drafts?: Listed[];
  failed: Failed[];
  cursor: string | null;
  /** The mailboxes hold older drafts than the phone. */
  partial: boolean;
  query: string;
  refreshing: boolean;
  /** The last read failed: what is shown may be out of date. */
  stale: boolean;
  loadingMore: boolean;
  moreFailed: boolean;
  /** How the last send of a draft ended, when the email is not on its way. */
  sends: ReadonlyMap<string, Sent>;
  /** Being sent or discarded, or about to be. They are out of the list, and come back in their place if it doesn't happen. */
  away: ReadonlySet<string>;
  /** Written here and not saved yet. The list shows it already, because it is also what a send from there sends. */
  unsaved: ReadonlyMap<string, Partial<Listed>>;
};
export type Edited = { status: 'saved'; draft: Opened;
  /** What landed is an earlier save of this person. This text is still to be saved, on top of it. */
  earlier?: true;
  /** Somebody else has changed more of it since. */
  other?: true }
  | { status: Exclude<Saving['status'], 'saved' | 'failed'> | 'replaced' | 'turned_down' | Failed['reason'];
    /** What the mailbox holds now, when it was asked after the save. */
    latest?: Reading;
    /** Why nothing has left the phone. */
    cause?: Cause };
export type Change = { to: string[]; cc: string[]; bcc: string[]; subject: string; body?: string };
export type Problem = Exclude<Sending, { status: 'sent' | 'held' }>;
/** `draft`: what was sent, or the row when it never came that far. */
export type Sent = { draft: Item; result: Problem };
export type SendOptions = { anyway?: boolean;
  /** The person looked in Sent, did not find the email and confirmed. Names the send that was unconfirmed. */
  again?: string };
export type DraftStore = ReturnType<typeof createDrafts>;

export const keyOf = ({ mailboxId, id }: Ref) => mailboxId + '\n' + id;
// Longer than the server waits for the mailbox, so its answer always comes first.
const limits = { list: 65000, open: 50000, read: 45000, look: 45000, save: 95000, send: 90000, discard: 105000 };
const empty: Omit<State, 'sends' | 'away' | 'unsaved'> = { drafts: undefined, failed: [], cursor: null, partial: false, query: '', refreshing: false, stale: false, loadingMore: false, moreFailed: false };
/** Coming back to the list within this time doesn't ask every mailbox again. */
export const fresh = 60000;
/** With the tab closed, the drafts are read ahead again after this time. */
export const ageing = 5 * 60000;
const batch = 25;
/** The most the server reads ahead in one request, and the most that is remembered. */
const ahead = 30;
const most = 120;
/** How long something is tried that can't leave the phone. After that the draft comes back. */
export const patience = 10 * 60000;
/** What stays on the phone for the next time the app opens: the newest drafts, with their texts unless one is very long. */
const place = 'copy/drafts';
const newest = 60;
const long = 50_000;
type Copy = { drafts: Listed[]; partial: boolean; read: { draft: Opened; at: number }[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Text typed for `before` can be saved to `now`. Not when another part is kept: words could be sent twice or left out. */
function sameParts(before: Opened, now: Opened) {
  const kept = ({ from, attachments, edit, text }: Opened) =>
    [from, attachments, edit && [edit.signature, edit.quote, edit.body === null ? text : '']];
  return !!now.edit && now.canEdit && same(kept(before), kept(now));
}
const bare = (list: string[]) => list.flatMap(addresses).map(address => address.toLowerCase());
/** It goes out from another address than the inbox, or the answers go to another one. Only its page says so. */
const elsewhere = (draft: Opened) => !!draft.replyTo.length || !same(bare([draft.from]), bare([draft.mailbox]));
/** A row names the first five recipients: of Cc when there is no To. */
const named = ({ to, cc }: Pick<Opened, 'to' | 'cc'>) => (to.length ? to : cc).slice(0, 5);
/** What a row shows of a draft. */
const shown = (draft: Pick<Opened, 'to' | 'cc' | 'subject'>, text: string) =>
  ({ subject: draft.subject, to: named(draft), preview: text.replace(/\s+/g, ' ').trim().slice(0, 200) });
const rowOf = (row: Listed, draft: Opened): Listed =>
  ({ ...row, id: draft.id, writtenAt: draft.writtenAt ?? row.writtenAt, ...shown(draft, draft.edit?.body ?? draft.text ?? row.preview) });
/** There are drafts after these. While no mailbox answers, the phone only knows where its own end. */
export const hasOlder = ({ cursor, stale, partial }: State) => !!cursor || stale && partial;
/** The list as it is now: without what is leaving, and with what was typed. */
export const listOf = ({ drafts, away, unsaved }: State) => drafts?.filter(row => !away.has(keyOf(row)))
  .map(row => unsaved.has(keyOf(row)) ? { ...row, ...unsaved.get(keyOf(row)) } : row);
/** The server cuts a long subject in the list. */
const looksLike = (row: Listed, draft: Opened) => draft.subject.slice(0, 300) === row.subject.slice(0, 300) &&
  Date.parse(draft.writtenAt ?? '') === Date.parse(row.writtenAt) && same(bare(named(draft)), bare(row.to));
/** Each provider has its own spaces, bullets and quotation marks in the list. */
const letters = (text: string) => text.slice(0, 2000).replace(/[\s!-/:-@[-`{-\u00bf\u2000-\u206f\u2190-\u2bff\u3000-\u303f\ufe0f\ufeff]+/g, '');
/** Whether the row shows how the email begins. In Gmail and Outlook somebody can change the text, and the time stays the same. */
function begins({ preview }: Listed, { text, edit }: Opened) {
  // Too long to be shown, so there is nothing to compare.
  if (text === null) return true;
  const words = letters(preview);
  return words ? letters(text).startsWith(words) : !letters(edit?.body ?? text);
}
/** The mailbox already holds this change. */
export const holds = ({ to, cc, bcc, subject, edit }: Opened, change: Change) =>
  same([to, cc, bcc].map(bare), [change.to, change.cc, change.bcc].map(bare)) &&
  subject === change.subject && (change.body === undefined || edit?.body?.trimEnd() === change.body.trimEnd());
/** Nobody else has changed it: what the mailbox holds now is a save of this person whose answer was lost. */
const own = (before: Opened, now: Opened, tried: Change[]) => sameParts(before, now) && tried.some(change => holds(now, change));

// One per signed-in account and workspace. It outlives its screens: an app lock takes them away (`stop`), but not what
// is being sent. The list is only as true as the last read, and it starts with what the phone kept of that. A draft that
// is opened, saved or sent is read from the mailbox again.
export function createDrafts(request: Request, workspaceId: string, now = Date.now, {
  /** When to ask what came of a send whose answer was lost. */
  pauses = [1500, 5000, 12000],
  /** How long to wait before something that couldn't leave the phone is tried again. The last one repeats. */
  waits = [1500, 3000, 6000, 12000, 30000],
  /** The search to start with. */
  query = '',
  /** Whose drafts these are. */
  person = undefined as string | undefined,
  /** False once that person has signed out. Nothing is asked or tried again for them then. */
  current = (): boolean => true,
  /** Of that person, encrypted on the phone (src/storage). */
  kept = undefined as Memory | undefined,
  /** The file that was opened under the first name is the same one under the second (files/loader.ts). */
  also = (_from: string, _to: string): void => {},
  /** For the tries that follow. */
  clock = realTime,
} = {}) {
  let state: State = { ...empty, query: query.trim(), sends: new Map(), away: new Set(), unsaved: new Map() };
  /** Its screens are there. */
  let live = true;
  const listeners = new Set<() => void>();
  const controllers = new Set<AbortController>();
  /** Drafts already read, to show at once when one is opened. */
  const shelf = new Map<string, { draft: Opened; at: number }>();
  /** The server is from before drafts were read ahead. */
  let alone = false;
  const set = (change: Partial<State>) => {
    state = { ...state, ...change };
    if (change.drafts) keep();
    listeners.forEach(notify => notify());
  };
  /** Not what a search found. A draft that may have gone out has to be read again before somebody does anything with it. */
  function keep(rows = state.query ? undefined : state.drafts) {
    const drafts = rows?.slice(0, newest);
    if (drafts) kept?.set(place, { drafts, partial: state.partial || drafts.length < rows!.length, read: drafts.flatMap(row => {
      const read = shelf.get(keyOf(row));
      return read && !doubt(read.draft) && (read.draft.text?.length ?? 0) < long ? [read] : [];
    }) } satisfies Copy);
  }
  /** What the phone has. */
  function before(): Partial<State> {
    const copy = kept?.get<Copy>(place);
    if (!copy) return {};
    try {
      const { drafts } = parseListing({ drafts: copy.drafts, failed: [] });
      for (const { draft, at } of copy.read) {
        const read = parseOpened(draft);
        if (!shelf.has(keyOf(read))) shelf.set(keyOf(read), { draft: read, at });
      }
      return { drafts, partial: copy.partial };
    } catch {
      kept?.set(place, undefined);
      return {};
    }
  }
  /** The list as the phone has it. Behind a search, that is the only place. */
  const behind = () => kept?.get<Copy>(place)?.drafts;
  /** The rows here with these words, as the server looks for them (client-api/mobile-drafts.ts): its answer takes their
   * place without a jump. None is no answer yet, unless the server gives none (`over`). */
  function found(query: string, over: boolean): Listed[] | undefined {
    const words = query.toLowerCase();
    const rows = new Map([...behind() ?? [], ...state.drafts ?? []].map(row => [keyOf(row), row]));
    const matches = [...rows.values()].filter(row => {
      const { subject, to, preview } = { ...row, ...state.unsaved.get(keyOf(row)) };
      return [subject, preview, ...to].some(text => text.toLowerCase().includes(words));
    });
    return matches.some(row => !state.away.has(keyOf(row))) || over && behind() ? matches : undefined;
  }
  const had = before();
  state = { ...state, ...had, ...(state.query ? { drafts: found(state.query, false) } : {}) };

  /** Whatever waits for a better moment. */
  const waiting = new Set<() => void>();
  /** The moment may have come: the app is back, or the server has just answered. */
  const wake = () => [...waiting].forEach(go => go());
  /** `full`: the time itself is what is waited for. */
  const pause = (ms: number, full = false) => new Promise<void>((resolve, reject) => {
    const go = () => {
      clock.clear(timer);
      waiting.delete(go);
      if (current()) resolve(); else reject(new NotAsked('Signed out'));
    };
    const timer = clock.set(go, ms);
    if (!full) waiting.add(go);
  });
  /** Tries for as long as nothing has left the phone: there is no connection, or the app is locked. */
  async function insist<T>(work: () => Promise<T>, until: number): Promise<T> {
    let why: NotAsked | undefined;
    for (let tries = 0; now() <= until; tries++) {
      try { return await work(); }
      catch (error) {
        if (!(error instanceof NotAsked)) throw error;
        // Without a connection that stays the reason. Once the app was left, a try doesn't know it any more.
        if (!why?.offline) why = error;
      }
      await pause(waits[Math.min(tries, waits.length - 1)]);
    }
    throw why ?? new NotAsked('Too late', true);
  }
  /** Reads a draft for a send. That changes nothing, so without an answer it is just read again. */
  const reread = (ref: Ref, until: number) => insist(() => read(ref, true).catch(error => {
    throw hasStatus(error) || error instanceof WorkspaceUnavailable ? error : new NotAsked('No answer', true);
  }), until);

  /** `theirs`: something this person did. It goes on when the app locks in the middle of it. */
  async function call(op: keyof typeof limits, args: object, theirs = op === 'save' || op === 'send' || op === 'discard') {
    if (!current()) throw new NotAsked('Signed out');
    const controller = new AbortController();
    if (!theirs) controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), limits[op]);
    try {
      return parseReply(await Promise.race([
        request('/drafts', { method: 'POST', body: { op, workspaceId, ...args }, signal: controller.signal, ...(theirs ? { decidedBy: person } : {}) }),
        new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Timed out')))),
      ]), workspaceId);
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }

  // Each search moves `turn` on, each draft that left or was saved moves
  // `changes`. A list read from before that is thrown away and asked for again.
  let turn = 0;
  let changes = 0;
  let readAt = -Infinity;
  let reading: { turn: number; work: Promise<void> } | undefined;
  /** The mailboxes haven't been asked for this search yet. */
  let due = false;
  /** `all`: the person asked, so older pages are read again too. */
  async function refresh(all = true): Promise<void> {
    // Nobody looks at it. It is read when the screens are back.
    if (!live) return;
    if (reading?.turn === turn) return reading.work;
    const mine = turn;
    due = false;
    const { query } = state;
    const work = (async () => {
      set({ refreshing: true });
      try {
        while (live) {
          const before = changes;
          const page = parseListing(await call('list', query ? { q: query } : {}));
          if (mine !== turn) return;
          if (before !== changes) continue;
          const last = page.drafts.at(-1)?.writtenAt;
          // What the phone had makes way for the first answer.
          const older = all || !last || !page.cursor || readAt < 0 ? []
            : state.drafts?.filter(row => Date.parse(row.writtenAt) < Date.parse(last)) ?? [];
          readAt = now();
          wake();
          const rows = older.length ? { drafts: [...page.drafts, ...older], cursor: state.cursor } : page;
          set({ ...page, ...rows, stale: false, moreFailed: false, ...(query ? {} : { partial: !!rows.cursor }) });
          if (!query) void readAhead(page.drafts);
          return;
        }
      } catch { if (mine === turn) set({ stale: true, ...(query && !state.drafts ? { drafts: found(query, true) } : {}) }); }
      finally {
        if (mine === turn) { reading = undefined; set({ refreshing: false }); }
      }
    })();
    reading = { turn, work };
    return work;
  }

  function shelve(draft: Opened) {
    if (!live) return;
    shelf.delete(keyOf(draft));
    shelf.set(keyOf(draft), { draft, at: now() });
    for (const key of shelf.keys()) { if (shelf.size <= most) break; shelf.delete(key); }
    keep();
  }
  /** Reads a page of the list in one request, behind it. Whatever it leaves out is read when it is opened. */
  async function readAhead(rows: Listed[]) {
    const listed = new Set(state.drafts?.map(keyOf));
    // Gone from the list, or from a mailbox this person no longer sees.
    for (const key of [...shelf.keys()]) if (!listed.has(key)) shelf.delete(key);
    // Coming back to the list doesn't read again what is here and still looks the same.
    const wanted = rows.filter(row => {
      const copy = shelf.get(keyOf(row));
      return !copy || now() - copy.at > ageing || !looksLike(row, copy.draft);
    }).slice(0, ahead);
    if (alone || !wanted.length) return;
    const before = changes;
    try {
      const drafts = parseAhead(await call('open', { items: wanted.map(({ mailboxId, id }) => ({ mailboxId, id })) }));
      // Saved, sent or discarded meanwhile: this may be from before that.
      if (before !== changes) return;
      const asked = new Set(wanted.map(keyOf));
      // A swipe sends what was read, so the row has to say that.
      drafts.filter(draft => asked.has(keyOf(draft))).forEach(draft => { shelve(draft); relist(draft); });
      // The rows know now what can be done with each of them.
      set({});
    } catch (error) { if (hasStatus(error) && error.status === 400) alone = true; }
  }

  async function more(): Promise<void> {
    const { cursor, query, loadingMore } = state;
    if (loadingMore || !hasOlder(state)) return;
    const mine = turn;
    if (!cursor) {
      set({ loadingMore: true, moreFailed: false });
      await refresh(false);
      if (mine !== turn) return;
      const { stale } = state;
      set({ loadingMore: false, moreFailed: stale });
      return stale ? undefined : more();
    }
    if (reading) return;
    set({ loadingMore: true, moreFailed: false });
    try {
      const page = parseListing(await call('list', { cursor, ...(query ? { q: query } : {}) }));
      // A refresh or another search in between started the list over.
      if (mine !== turn || state.cursor !== cursor) return;
      const known = new Set(state.drafts?.map(keyOf));
      set({ drafts: [...state.drafts ?? [], ...page.drafts.filter(row => !known.has(keyOf(row)))], cursor: page.cursor, ...(query ? {} : { partial: !!page.cursor }),
        failed: [...state.failed, ...page.failed.filter(row => !state.failed.some(old => old.mailboxId === row.mailboxId))] });
      if (!query) void readAhead(page.drafts);
    } catch { if (mine === turn) set({ moreFailed: true }); }
    finally { if (mine === turn) set({ loadingMore: false }); }
  }

  /** Looks through the drafts on the phone, at once. */
  function find(text: string) {
    const query = text.trim();
    if (query === state.query) return;
    turn++;
    reading = undefined;
    readAt = -Infinity;
    due = true;
    const { failed, stale, partial } = state;
    set({ ...empty, failed, stale, partial, ...(query ? { drafts: found(query, stale) } : before()), query });
  }
  /** Looks through the mailboxes too. */
  function search(text: string) {
    find(text);
    if (due) void refresh();
  }

  /** The row shows what the mailbox holds again. */
  function saved(ref: Ref) {
    if (!state.unsaved.has(keyOf(ref))) return;
    const unsaved = new Map(state.unsaved);
    unsaved.delete(keyOf(ref));
    set({ unsaved });
  }
  /** A save can give a draft a new id. In the list it stays the same row. */
  const names = new Map<string, string>();
  const nameOf = (ref: Ref) => names.get(keyOf(ref)) ?? keyOf(ref);

  /** Changes the rows it is about, or takes them away. Also in the list that a search has taken the place of. */
  function changeRows(which: (row: Listed) => boolean, to?: (row: Listed) => Listed) {
    const over = (rows: Listed[]) => !rows.some(which) ? rows : to ? rows.map(row => which(row) ? to(row) : row) : rows.filter(row => !which(row));
    const other = state.query ? behind() : undefined;
    if (other) keep(over(other));
    return state.drafts && over(state.drafts);
  }

  function leave(refs: Ref[]) {
    if (!refs.length) return;
    changes++;
    refs.forEach(saved);
    const keys = new Set(refs.map(keyOf));
    keys.forEach(key => shelf.delete(key));
    set({ drafts: changeRows(row => keys.has(keyOf(row))), away: new Set([...state.away].filter(key => !keys.has(key))) });
  }
  /** Out of the list at once, before the mailbox knows. */
  function hide(refs: Ref[]) { set({ away: new Set([...state.away, ...refs.map(keyOf)]) }); }
  function show(refs: Ref[]) {
    const keys = refs.map(keyOf);
    if (keys.some(key => state.away.has(key))) set({ away: new Set([...state.away].filter(key => !keys.includes(key))) });
  }

  /** The version whose send is uncertain. It is remembered for as long as the app runs, so opening the draft again doesn't make it look unsent. */
  const doubts = new Map<string, string>();
  const sending = new Map<string, Promise<Sending>>();

  function mark(draft: Item, result?: Problem) {
    if (!result && !state.sends.has(keyOf(draft))) return;
    const sends = new Map(state.sends);
    if (result) sends.set(keyOf(draft), { draft, result }); else sends.delete(keyOf(draft));
    set({ sends });
  }
  /** The row says what was learned about its sends after the list was read. */
  function known(ref: Ref, unconfirmed: boolean) {
    const key = keyOf(ref);
    const drafts = changeRows(row => keyOf(row) === key && row.unconfirmed !== unconfirmed, row => ({ ...row, unconfirmed }));
    if (drafts !== state.drafts) set({ drafts });
  }

  /** The row says what was read after the list was. */
  function relist(draft: Opened) {
    const drafts = changeRows(row => keyOf(row) === keyOf(draft) && !(Date.parse(draft.writtenAt ?? '') < Date.parse(row.writtenAt)) &&
      !(looksLike(row, draft) && begins(row, draft)), row => rowOf(row, draft));
    if (drafts !== state.drafts) set({ drafts });
  }

  async function read(ref: Ref, theirs = false): Promise<Reading> {
    const before = changes;
    const reply = parseReading(await call('read', { mailboxId: ref.mailboxId, id: ref.id }, theirs));
    if (reply.status !== 'ok' && reply.status !== 'failed') leave([ref]);
    if (reply.status !== 'ok') return reply;
    const { draft } = reply;
    const key = keyOf(draft);
    // One from before a save is older than what is already here.
    if (before === changes) { shelve(draft); relist(draft); }
    if (sending.has(key)) return reply;
    known(draft, draft.unconfirmed || draft.earlier);
    // The server knows every send of this version, also from before the app was closed.
    if (draft.unconfirmed) doubts.set(key, draft.version);
    else if (doubts.get(key) === draft.version) doubts.delete(key);
    const last = state.sends.get(key);
    if (last && (!('version' in last.draft) || last.draft.version !== draft.version || (last.result.status === 'uncertain' && !draft.unconfirmed))) mark(draft);
    // Its row offers what can be done with it now, also when it says the same.
    set({});
    return reply;
  }

  /** The first one is the second one now. */
  function written(draft: Opened, next: Opened) {
    const key = keyOf(draft);
    changes++;
    shelf.delete(key);
    shelve(next);
    // Read since then, the list has it under its new id already.
    if (!state.drafts?.some(row => keyOf(row) === keyOf(next))) names.set(keyOf(next), nameOf(draft));
    const doubt = doubts.get(key);
    if (doubt) doubts.set(keyOf(next), doubt);
    mark(draft);
    set({ away: new Set([...state.away].map(gone => gone === key ? keyOf(next) : gone)), drafts: changeRows(row => keyOf(row) === key, row => rowOf(row, next)) });
    saved(draft);
  }

  /** The files of a draft, as it was when it was read. */
  const files = ({ mailboxId, id, version, attachments }: Opened) =>
    filesOf(request, '/drafts', { op: 'file', workspaceId, mailboxId, id, version }, attachments.map(({ name, size }) => ({ name, bytes: size })));

  async function save(draft: Opened, change: Change): Promise<Saving> {
    const { mailboxId, id, version } = draft;
    const reply = parseSaving(await call('save', { mailboxId, id, version, ...change }));
    if (reply.status === 'gone' || reply.status === 'sent' || reply.status === 'held') leave([draft]);
    if (reply.status === 'saved' && reply.draft) {
      // The server put new words in exactly this version, so what was opened of its files is still theirs.
      if (same(draft.attachments, reply.draft.attachments)) {
        const next = files(reply.draft);
        files(draft).forEach(({ key }, i) => also(key, next[i].key));
      }
      written(draft, reply.draft);
    }
    return reply;
  }

  /**
   * Saves what was typed for `draft`. Without a clear answer, what the mailbox holds now tells how it went. `tried`: saves
   * of this same version that got none either.
   */
  async function edit(draft: Opened, change: Change, tried: Change[] = []): Promise<Edited> {
    const key = keyOf(draft);
    set({ unsaved: new Map(state.unsaved).set(key, { ...shown(change, change.body ?? draft.edit?.body ?? draft.text ?? ''),
      writtenAt: state.unsaved.get(key)?.writtenAt ?? new Date(now()).toISOString() }) });
    const reply = await save(draft, change).catch(notSaved);
    if ('cause' in reply) return { status: 'unavailable', cause: reply.cause };
    const { status } = reply;
    if (status === 'saved' && reply.draft) return { status, draft: reply.draft };
    if (status !== 'saved' && status !== 'failed' && status !== 'changed')
      return { status, ...(status === 'gone' || status === 'sent' || status === 'held' ? { latest: { status } } : {}) };
    const latest = await read(draft).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
    /** Nobody can tell yet. */
    const open = { status: status === 'failed' ? reply.reason : 'unavailable' } as const;
    if (latest.status === 'failed') return status === 'changed' ? { status: latest.reason } : open;
    if (latest.status !== 'ok') return { status: latest.status, latest };
    const held = latest.draft;
    // Also when the mailbox stored it in its own way.
    const here = holds(held, change) || status === 'saved' && held.version !== draft.version;
    if (here || own(draft, held, tried)) {
      written(draft, held);
      return { status: 'saved', draft: held, ...(!here ? { earlier: true } : !sameParts(draft, held) ? { other: true } : {}) };
    }
    if (status !== 'changed' && held.version === draft.version) return open;
    return { status: sameParts(draft, held) ? 'changed' : 'replaced', latest };
  }
  /** For a discard: the draft as this person's own saves have left it, when one of them got no answer. */
  async function landed(draft: Opened, tried: Change[], until: number): Promise<Opened | undefined> {
    const found = await reread(draft, until);
    if (found.status !== 'ok' || !own(draft, found.draft, tried)) return;
    written(draft, found.draft);
    return found.draft;
  }

  /** What came of a send whose answer was lost. Only reads, so it can't send anything. */
  async function trace(draft: Opened): Promise<Sending> {
    const until = now() + patience;
    for (const wait of pauses) {
      await pause(wait, true);
      const { status, ...found } = await reread(draft, until).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
      if (status === 'sent' || status === 'held' || status === 'gone') return { status };
      // It ended without an answer from the mailbox. Asking again tells nothing new.
      if ('draft' in found && found.draft.again) break;
    }
    return { status: 'uncertain' };
  }

  /** What a send leaves behind. Also of one that stopped before the mailbox was asked. */
  function over(draft: Item, result: Sending) {
    const key = keyOf(draft);
    if (result.status === 'sent' || result.status === 'held' || result.status === 'gone') {
      doubts.delete(key);
      mark(draft);
      return leave([draft]);
    }
    if (result.status === 'uncertain' && 'version' in draft) doubts.set(key, draft.version);
    // The row still shows the version before it.
    if (result.status === 'changed') { changes++; shelf.delete(key); if (state.drafts) void refresh(false); }
    if ('version' in draft) known(draft, doubts.has(key) || draft.earlier);
    mark(draft, result);
  }

  /**
   * Sends exactly this version. Until something has left the phone it is tried again, and after `until` it comes back.
   * Once it was asked, it is never asked again by itself: a lost answer is looked up.
   */
  function send(draft: Opened, { anyway, again }: SendOptions = {}, until = now() + patience): Promise<Sending> {
    const key = keyOf(draft);
    const running = sending.get(key);
    if (running) return running;
    const { mailboxId, id, version } = draft;
    const work = (async (): Promise<Sending> => {
      try {
        return parseSending(await insist(() => call('send', { mailboxId, id, version, ...(anyway ? { sendAnyway: true } : {}), ...(again ? { again } : {}) }), until));
      } catch (error) {
        const code = turnedAway(error);
        return code ? { status: 'refused', reason: 'unavailable', detail: { code } } : trace(draft);
      }
    })().then(result => {
      sending.delete(key);
      over(draft, result);
      return result;
    });
    sending.set(key, work);
    return work;
  }

  /** `open`: this version may have gone out. `earlier`: the one before it was changed may have. */
  function doubt(draft: Opened): 'open' | 'earlier' | undefined {
    const version = doubts.get(keyOf(draft));
    return draft.unconfirmed || version === draft.version ? 'open' : version || draft.earlier ? 'earlier' : undefined;
  }

  /** Whether a send of this draft, or of an earlier version, may have gone out. Null: nobody could tell. */
  const doubtful = (row: Ref & { unconfirmed: boolean | null }): boolean | null => doubts.has(keyOf(row)) || row.unconfirmed;

  /** What was read ahead, while the row still shows the same. */
  function copy(row: Listed) {
    const draft = shelf.get(keyOf(row))?.draft;
    return draft && looksLike(row, draft) ? draft : undefined;
  }
  /** Everything a row can say or offer, as one text. Every read of the list makes new rows, and only one with another face
   * has to be drawn again. The version stands for the words of the email. */
  function face(row: Listed): string {
    const read = shelf.get(keyOf(row))?.draft;
    return JSON.stringify([row, state.sends.get(keyOf(row))?.result, doubtful(row), read && [doubt(read), { ...read, text: '', edit: null }]]);
  }
  /** The draft behind a row that wasn't read ahead, as long as it still is what the row shows. Otherwise, how the send ends here. */
  async function exact(row: Listed, until = now() + patience): Promise<Opened | Sending> {
    const reading = await reread(row, until).catch((error: unknown): Sending =>
      ({ status: 'refused', reason: 'unavailable', detail: { code: turnedAway(error) ?? 'our_side' } }));
    if (reading.status === 'failed') return { status: 'refused', reason: reading.reason };
    if (reading.status !== 'ok') return reading;
    const { draft } = reading;
    if (!looksLike(row, draft) || !begins(row, draft)) return { status: 'changed' };
    if (doubt(draft)) return { status: 'uncertain' };
    // Nobody has seen yet who else gets it, that it has files, or that another address is involved.
    const seen = !elsewhere(draft) && !draft.attachments.length && draft.to.length + draft.cc.length + draft.bcc.length <= row.to.length;
    return seen ? draft : { status: 'refused', reason: 'recipients', detail: { code: 'unseen' } };
  }
  /** How the last send of exactly this version ended. */
  function last(draft: Opened): Problem | undefined {
    const found = state.sends.get(keyOf(draft));
    return found && 'version' in found.draft && found.draft.version === draft.version ? found.result : undefined;
  }

  /** A few at a time. What changed since it was shown stays. What isn't confirmed counts as not discarded, and the list is read again. */
  async function discard(refs: Item[], until = now() + patience): Promise<Discarded[]> {
    const results = new Map<string, Discarded>(refs.map(({ mailboxId, id }) => [keyOf({ mailboxId, id }), { mailboxId, id, status: 'failed' }]));
    async function ask() {
      const items = refs.filter(row => !sending.has(keyOf(row)) && results.get(keyOf(row))!.status === 'failed')
        .map(row => ({ mailboxId: row.mailboxId, id: row.id, ...('version' in row ? { version: row.version } : { writtenAt: row.writtenAt }) }));
      for (let at = 0; at < items.length; at += batch) {
        const part = parseDiscarded(await insist(() => call('discard', { items: items.slice(at, at + batch) }), until));
        for (const row of part) if (results.has(keyOf(row))) results.set(keyOf(row), row);
        const left = part.filter(row => row.status !== 'failed' && row.status !== 'refused' && row.status !== 'changed');
        const sends = new Map(state.sends);
        for (const row of left) { sends.delete(keyOf(row)); doubts.delete(keyOf(row)); }
        set({ sends });
        leave(left);
        if (part.some(row => row.status === 'changed')) { part.forEach(row => shelf.delete(keyOf(row))); void refresh(false); }
      }
    }
    // Asked once more when the answer was lost. What is in Trash by then counts as discarded.
    await ask().catch(ask).catch(() => { void refresh(false); });
    return [...results.values()];
  }

  return {
    get: () => state,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    refresh, more, find, search, read, save, edit, landed, written, saved, send, discard, hide, show, over, copy, face, exact, doubt, doubtful, nameOf, pause, wake,
    /** The draft as it was last read, to show while it is read again. A send or a save still names its version, so an old copy can't be acted on. */
    peek: (ref: Ref) => sending.has(keyOf(ref)) ? undefined : shelf.get(keyOf(ref))?.draft,
    /** How exactly this version looks to who gets it. */
    look: async ({ mailboxId, id, version }: Opened) => readFormatted((await call('look', { mailboxId, id, version })).formatted),
    /** When the app opens or comes back. A mailbox without drafts is not contacted for this. */
    preload() { wake(); if (!state.query && now() - readAt > ageing) void refresh(false); },
    /** When the list comes into view. */
    visit() { if (!state.drafts || state.stale || now() - readAt > fresh) void refresh(false); },
    /**
     * Whether a row can be sent as it is. Undefined: somebody has to read or decide something first. A row doesn't say
     * that it goes out from another address, or that the answers go to one, so such a draft has to be opened too.
     * `held`: someone else is asked to approve it.
     */
    sendable(row: Listed): 'sent' | 'held' | undefined {
      const failed = state.sends.get(keyOf(row))?.result;
      const draft = copy(row);
      // What this person may do with it doesn't depend on its words, which can have been typed just now.
      const read = shelf.get(keyOf(row))?.draft;
      if (!row.to.length || doubtful(row) || read && !read.canSend || draft && (elsewhere(draft) || !!doubt(draft)) ||
        failed && !(failed.status === 'refused' && failed.reason === 'unavailable')) return;
      return read?.held ? 'held' : 'sent';
    },
    last,
    /**
     * What somebody has to decide before this is sent, because Undo can't help with it. `check`: this very email may be
     * out already. `anyway`: somebody else has answered. `send`: an earlier version may be out. `typed`: what is on screen
     * isn't what the mailbox holds, so it will be another email.
     */
    question(draft: Opened, typed: boolean): 'check' | 'anyway' | 'send' | undefined {
      if (!typed && last(draft)?.status === 'collision') return 'anyway';
      const why = doubt(draft);
      return why && (why === 'open' && !typed ? 'check' : 'send');
    },
    /**
     * What a confirmed second send gives back. Used up while a send with it has no clear
     * outcome, until the draft is read again. A send that certainly didn't go out uses nothing up.
     */
    again(draft: Opened): string | undefined {
      const last = state.sends.get(keyOf(draft));
      const used = sending.has(keyOf(draft)) || last?.draft === draft && last.result.status === 'uncertain';
      return doubt(draft) === 'open' && !used && draft.again || undefined;
    },
    files,
    /** Its screens are there, with this search. React may mount them twice in development. */
    start(query = state.query) {
      live = true;
      find(query);
      // Asked for when somebody comes to the list.
      due = false;
      wake();
    },
    /** Its screens are gone: the app is locked, or another workspace is open. What was sent or saved goes on. */
    stop() {
      live = false;
      turn++;
      reading = undefined;
      readAt = -Infinity;
      shelf.clear();
      controllers.forEach(controller => controller.abort());
      set({ ...empty, ...before() });
    },
  };
}
