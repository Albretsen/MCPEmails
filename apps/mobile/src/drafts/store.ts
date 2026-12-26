import { addresses } from '../approval/addressUtils.ts';
import { hasStatus, NotAsked, WorkspaceUnavailable } from '../auth/accountTransport.ts';
import { filesOf, type OnBytes } from '../files/server.ts';
import { t } from '../i18n/index.ts';
import { parseAhead, parseDiscarded, parseListing, parseReading, parseReply, parseSaving, parseSending,
  type Cause, type Discarded, type Failed, type Listed, type Opened, type Reading, type Ref, type Saving, type Sending } from './contract.ts';
import { sendProblem } from './words.ts';
import { readFormatted } from '../message/formatted.ts';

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

export type Request = (path: string, options?: { method?: 'POST'; body?: unknown; signal?: AbortSignal; onBytes?: OnBytes }) => Promise<unknown>;
export type State = {
  /** Undefined until the first read for this search lands. */
  drafts?: Listed[];
  failed: Failed[];
  cursor: string | null;
  query: string;
  refreshing: boolean;
  /** The last read failed: what is shown may be out of date. */
  stale: boolean;
  loadingMore: boolean;
  moreFailed: boolean;
  sends: ReadonlyMap<string, Sent>;
  notices: Notice[];
};
/** `latest`: what the mailbox holds now, when it was asked after the save. */
export type Edited = { status: 'saved'; draft: Opened | null }
  | { status: Exclude<Saving['status'], 'saved' | 'failed'> | 'replaced' | Failed['reason']; latest?: Reading };
export type Change = { to: string[]; cc: string[]; bcc: string[]; subject: string; body?: string };
/** Where a send of one draft is, or how it ended without the email on its way. */
export type Sent = { draft: Opened; result?: Exclude<Sending, { status: 'sent' | 'held' }> };
export type SendOptions = { anyway?: boolean;
  /** The person looked in Sent, did not find the email and confirmed. Names the send that was unconfirmed. */
  again?: string };
/** `keep`: it stays until somebody dismisses it. */
export type Notice = { id: number; subject?: string; message: string; keep: boolean;
  /** About unsaved text in this draft. Gone once it is opened. */
  unsaved?: string;
  /** The draft is still there, so it can be opened from the notice. */
  ref?: Ref };
/** Outlives the store, so the outcome of a send isn't lost when the app locks. */
export type Kept = { sends: Map<string, Sent>; doubts: Map<string, string>; notices: Notice[] };
export type DraftStore = ReturnType<typeof createDrafts>;

export const keyOf = ({ mailboxId, id }: Ref) => mailboxId + '\n' + id;
// Longer than the server waits for the mailbox, so its answer always comes first.
const patience = { list: 65000, open: 50000, read: 45000, look: 45000, save: 95000, send: 90000, discard: 105000 };
const empty: Omit<State, 'sends' | 'notices'> = { drafts: undefined, failed: [], cursor: null, query: '', refreshing: false, stale: false, loadingMore: false, moreFailed: false };
/** Coming back to the list within this time doesn't ask every mailbox again. */
export const fresh = 60000;
/** With the tab closed, the drafts are read ahead again after this time. */
export const ageing = 5 * 60000;
const batch = 25;
/** The most the server reads ahead in one request, and the most that is remembered. */
const ahead = 30;
const most = 120;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Text typed for `before` can be saved to `now`. Not when another part is kept: words could be sent twice or left out. */
function sameParts(before: Opened, now: Opened) {
  const kept = ({ from, attachments, edit, text }: Opened) =>
    [from, attachments, edit && [edit.signature, edit.quote, edit.body === null ? text : '']];
  return !!now.edit && now.canEdit && same(kept(before), kept(now));
}
const bare = (list: string[]) => list.flatMap(addresses).map(address => address.toLowerCase());
/** The mailbox already holds this change: an earlier save landed and only its answer was lost. */
export const holds = ({ to, cc, bcc, subject, edit }: Opened, change: Change) =>
  same([to, cc, bcc].map(bare), [change.to, change.cc, change.bcc].map(bare)) &&
  subject === change.subject && (change.body === undefined || edit?.body?.trimEnd() === change.body.trimEnd());

// One per signed-in account and workspace. The list is only as true as the last
// read. A draft that is opened, saved or sent is read from the mailbox again.
export function createDrafts(request: Request, workspaceId: string, now = Date.now, {
  kept = { sends: new Map(), doubts: new Map(), notices: [] } as Kept,
  /** When to ask what came of a send whose answer was lost. */
  pauses = [1500, 5000, 12000],
  /** Resolves once the app is in front. Before that nothing can be asked. */
  ready = async () => {},
  /** The search to start with. */
  query = '',
} = {}) {
  let state: State = { ...empty, query: query.trim(), sends: new Map(kept.sends), notices: kept.notices };
  let live = true;
  const listeners = new Set<() => void>();
  const controllers = new Set<AbortController>();
  /** Drafts already read, to show at once when one is opened. In memory only, and gone with the store. */
  const shelf = new Map<string, { draft: Opened; at: number }>();
  /** The server is from before drafts were read ahead. */
  let alone = false;
  const set = (change: Partial<State>) => {
    if (!live) return;
    state = { ...state, ...change };
    listeners.forEach(notify => notify());
  };

  async function call(op: keyof typeof patience, args: object) {
    const controller = new AbortController();
    // What a person typed is still saved when the app locks in the middle of it.
    if (op !== 'save') controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), patience[op]);
    try {
      return parseReply(await Promise.race([
        request('/drafts', { method: 'POST', body: { op, workspaceId, ...args }, signal: controller.signal }),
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
  /** `all`: the person asked, so older pages are read again too. */
  function refresh(all = true): Promise<void> {
    if (reading?.turn === turn) return reading.work;
    const mine = turn;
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
          const older = all || !last || !page.cursor ? []
            : state.drafts?.filter(row => Date.parse(row.writtenAt) < Date.parse(last)) ?? [];
          readAt = now();
          set({ ...page, stale: false, moreFailed: false, ...(older.length ? { drafts: [...page.drafts, ...older], cursor: state.cursor } : {}) });
          if (!query) void readAhead(page.drafts);
          return;
        }
      } catch { if (mine === turn) set({ stale: true }); }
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
  }
  /** Reads a page of the list in one request, behind it. Whatever it leaves out is read when it is opened. */
  async function readAhead(rows: Listed[]) {
    const listed = new Set(state.drafts?.map(keyOf));
    // Gone from the list, or from a mailbox this person no longer sees.
    for (const key of [...shelf.keys()]) if (!listed.has(key)) shelf.delete(key);
    // Coming back to the list doesn't read again what is here and still looks the same.
    const wanted = rows.filter(row => {
      const copy = shelf.get(keyOf(row));
      return !copy || now() - copy.at > ageing || copy.draft.subject !== row.subject || Date.parse(copy.draft.writtenAt ?? '') !== Date.parse(row.writtenAt);
    }).slice(0, ahead);
    if (alone || !wanted.length) return;
    const before = changes;
    try {
      const drafts = parseAhead(await call('open', { items: wanted.map(({ mailboxId, id }) => ({ mailboxId, id })) }));
      // Saved, sent or discarded meanwhile: this may be from before that.
      if (before !== changes) return;
      const asked = new Set(wanted.map(keyOf));
      drafts.filter(draft => asked.has(keyOf(draft))).forEach(shelve);
    } catch (error) { if (hasStatus(error) && error.status === 400) alone = true; }
  }

  async function more() {
    const { cursor, query, loadingMore } = state;
    if (!cursor || loadingMore || reading) return;
    const mine = turn;
    set({ loadingMore: true, moreFailed: false });
    try {
      const page = parseListing(await call('list', { cursor, ...(query ? { q: query } : {}) }));
      // A refresh or another search in between started the list over.
      if (mine !== turn || state.cursor !== cursor) return;
      const known = new Set(state.drafts?.map(keyOf));
      set({ drafts: [...state.drafts ?? [], ...page.drafts.filter(row => !known.has(keyOf(row)))], cursor: page.cursor,
        failed: [...state.failed, ...page.failed.filter(row => !state.failed.some(old => old.mailboxId === row.mailboxId))] });
      if (!query) void readAhead(page.drafts);
    } catch { if (mine === turn) set({ moreFailed: true }); }
    finally { if (mine === turn) set({ loadingMore: false }); }
  }

  function search(text: string) {
    const query = text.trim();
    if (query === state.query) return;
    turn++;
    reading = undefined;
    set({ ...empty, query });
    void refresh();
  }

  function leave(refs: Ref[]) {
    if (!refs.length) return;
    changes++;
    const keys = new Set(refs.map(keyOf));
    keys.forEach(key => shelf.delete(key));
    set({ drafts: state.drafts?.filter(row => !keys.has(keyOf(row))) });
  }

  // The version whose send is uncertain. It is remembered for as long as the app
  // runs, so opening the draft again doesn't make it look unsent.
  const { doubts } = kept;
  const sending = new Map<string, Promise<Sending>>();
  /** Drafts that are open on a page, which shows what happens itself. */
  const watched = new Map<string, number>();

  function mark(draft: Opened, value?: Sent) {
    if (value) kept.sends.set(keyOf(draft), value); else kept.sends.delete(keyOf(draft));
    set({ sends: new Map(kept.sends) });
  }
  /** The row says what was learned about its sends after the list was read. */
  function known(ref: Ref, unconfirmed: boolean) {
    const key = keyOf(ref);
    if (state.drafts?.some(row => keyOf(row) === key && row.unconfirmed !== unconfirmed))
      set({ drafts: state.drafts.map(row => keyOf(row) === key ? { ...row, unconfirmed } : row) });
  }
  let count = 0;
  function notify(notice: Omit<Notice, 'id'>) {
    // Only the latest success is shown, and before what stays anyway.
    kept.notices = [{ ...notice, id: now() + ++count }, ...kept.notices.filter(old => (old.keep || notice.keep) && (!old.unsaved || old.unsaved !== notice.unsaved))].sort((a, b) => Number(a.keep) - Number(b.keep));
    set({ notices: kept.notices });
  }
  function dismiss(id: number) {
    if (!kept.notices.some(notice => notice.id === id)) return;
    kept.notices = kept.notices.filter(notice => notice.id !== id);
    set({ notices: kept.notices });
  }

  async function read(ref: Ref): Promise<Reading> {
    const before = changes;
    const reply = parseReading(await call('read', { mailboxId: ref.mailboxId, id: ref.id }));
    if (reply.status !== 'ok' && reply.status !== 'failed') leave([ref]);
    if (reply.status !== 'ok') return reply;
    const { draft } = reply;
    const key = keyOf(draft);
    // One from before a save is older than what is already here.
    if (before === changes) shelve(draft);
    if (sending.has(key)) return reply;
    known(draft, draft.unconfirmed || draft.earlier);
    // The server knows every send of this version, also from before the app was closed.
    if (draft.unconfirmed) doubts.set(key, draft.version);
    else if (doubts.get(key) === draft.version) doubts.delete(key);
    const last = kept.sends.get(key);
    if (last && (last.draft.version !== draft.version || (last.result?.status === 'uncertain' && !draft.unconfirmed))) mark(draft);
    return reply;
  }

  function written(draft: Opened, next: Opened | null) {
    changes++;
    shelf.delete(keyOf(draft));
    if (next) shelve(next);
    const doubt = doubts.get(keyOf(draft));
    if (next && doubt) doubts.set(keyOf(next), doubt);
    if (kept.sends.has(keyOf(draft))) mark(draft);
    // Some mailboxes give a saved draft a new id.
    set({ drafts: state.drafts?.map(row => keyOf(row) !== keyOf(draft) || !next ? row : { ...row, id: next.id, writtenAt: next.writtenAt ?? row.writtenAt, subject: next.subject,
      to: next.to, preview: (next.edit?.body ?? next.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) }) });
  }

  async function save(draft: Opened, change: Change): Promise<Saving> {
    const { mailboxId, id, version } = draft;
    const reply = parseSaving(await call('save', { mailboxId, id, version, ...change }));
    if (reply.status === 'gone' || reply.status === 'sent' || reply.status === 'held') leave([draft]);
    if (reply.status === 'saved') written(draft, reply.draft);
    return reply;
  }

  /** Saves what was typed for `draft`. When it wasn't saved, reads what the mailbox holds now, so the text can be saved to that instead. */
  async function edit(draft: Opened, change: Change): Promise<Edited> {
    const reply = await save(draft, change).catch((): Saving => ({ status: 'failed', reason: 'unavailable' }));
    if (reply.status === 'saved') return reply;
    if (reply.status !== 'failed' && reply.status !== 'changed')
      return { status: reply.status, ...(reply.status === 'gone' || reply.status === 'sent' || reply.status === 'held' ? { latest: { status: reply.status } } : {}) };
    const latest = await read(draft).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
    if (latest.status === 'failed') return { status: reply.status === 'failed' ? reply.reason : latest.reason };
    if (latest.status !== 'ok') return { status: latest.status, latest };
    const now = latest.draft;
    if (holds(now, change)) {
      written(draft, now);
      return { status: 'saved', draft: now };
    }
    if (reply.status === 'failed' && now.version === draft.version) return { status: reply.reason };
    return { status: sameParts(draft, now) ? 'changed' : 'replaced', latest };
  }

  /** What came of a send whose answer was lost. Only reads, so it can't send anything. */
  async function trace(draft: Opened): Promise<Sending> {
    for (const pause of pauses) {
      await new Promise(done => setTimeout(done, pause));
      await ready();
      if (!live) break;
      const { status, ...found } = await read(draft).catch((): Reading => ({ status: 'failed', reason: 'unavailable' }));
      if (status === 'sent' || status === 'held' || status === 'gone') return { status };
      // It ended without an answer from the mailbox. Asking again tells nothing new.
      if ('draft' in found && found.draft.again) break;
    }
    return { status: 'uncertain' };
  }

  function track(draft: Opened, work: Promise<Sending>) {
    const key = keyOf(draft);
    const { subject } = draft;
    mark(draft, { draft });
    const ended = work.then(result => {
      sending.delete(key);
      // The mark stays. The next store asks what came of it.
      if (!live) return result;
      if (result.status === 'uncertain') doubts.set(key, draft.version);
      if (result.status === 'sent' || result.status === 'held' || result.status === 'gone') leave([draft]);
      if (result.status === 'sent' || result.status === 'held') {
        doubts.delete(key);
        mark(draft);
        notify({ subject, message: result.status === 'sent' ? t('Email sent') : t('Approval requested. Not sent yet.'), keep: false });
      } else {
        // The row still shows the version before it.
        if (result.status === 'changed') { changes++; if (state.drafts) void refresh(false); }
        known(draft, doubts.has(key) || draft.earlier);
        mark(draft, result.status === 'gone' ? undefined : { draft, result });
        if (!watched.has(key)) notify({ subject, message: sendProblem(result)!, keep: true, ...(result.status === 'gone' ? {} : { ref: { mailboxId: draft.mailboxId, id: draft.id } }) });
      }
      return result;
    });
    sending.set(key, ended);
    return ended;
  }

  /** Sends the version on screen. Asked once: a lost answer is never asked again by itself. */
  function send(draft: Opened, { anyway, again }: SendOptions = {}): Promise<Sending> {
    const current = sending.get(keyOf(draft));
    if (current) return current;
    const { mailboxId, id, version } = draft;
    return track(draft, (async (): Promise<Sending> => {
      try {
        return parseSending(await call('send', { mailboxId, id, version, ...(anyway ? { sendAnyway: true } : {}), ...(again ? { again } : {}) }));
      } catch (error) {
        const code = turnedAway(error);
        return code ? { status: 'refused', reason: 'unavailable', detail: { code } } : live ? trace(draft) : { status: 'uncertain' };
      }
    })());
  }

  /** A few at a time. What changed since it was shown stays. What isn't confirmed counts as not discarded, and the list is read again. */
  async function discard(refs: (Opened | Listed)[]): Promise<Discarded[]> {
    const free = refs.filter(row => !sending.has(keyOf(row)));
    const items = free.map(row => ({ mailboxId: row.mailboxId, id: row.id, ...('version' in row ? { version: row.version } : { writtenAt: row.writtenAt }) }));
    const results = new Map<string, Discarded>(refs.map(({ mailboxId, id }) => [keyOf({ mailboxId, id }), { mailboxId, id, status: 'failed' }]));
    try {
      for (let at = 0; at < items.length; at += batch) {
        const part = parseDiscarded(await call('discard', { items: items.slice(at, at + batch) }));
        for (const row of part) if (results.has(keyOf(row))) results.set(keyOf(row), row);
        for (const row of part) if (row.status === 'discarded' || row.status === 'gone') { kept.sends.delete(keyOf(row)); doubts.delete(keyOf(row)); }
        set({ sends: new Map(kept.sends) });
        leave(part.filter(row => row.status !== 'failed' && row.status !== 'refused' && row.status !== 'changed'));
        if (part.some(row => row.status === 'changed')) void refresh(false);
      }
    } catch {
      // Not confirmed. The list is read again below.
      void refresh(false);
    }
    return [...results.values()];
  }

  return {
    get: () => state,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    refresh, more, search, read, save, edit, send, discard,
    /** The draft as it was last read, to show while it is read again. A send or a save still names its version, so an old copy can't be acted on. */
    peek: (ref: Ref) => sending.has(keyOf(ref)) ? undefined : shelf.get(keyOf(ref))?.draft,
    /** How exactly this version looks to who gets it. */
    look: async ({ mailboxId, id, version }: Opened) => readFormatted((await call('look', { mailboxId, id, version })).formatted),
    /** When the app opens or comes back. A mailbox without drafts is not contacted for this. */
    preload() { if (!state.query && now() - readAt > ageing) void refresh(false); },
    /** When the list comes into view. */
    visit() { if (!state.drafts || state.stale || now() - readAt > fresh) void refresh(false); },
    /** `open`: this version may have gone out. `earlier`: the one before it was changed may have. */
    doubt(draft: Opened): 'open' | 'earlier' | undefined {
      const version = doubts.get(keyOf(draft));
      return draft.unconfirmed || version === draft.version ? 'open' : version || draft.earlier ? 'earlier' : undefined;
    },
    /** Whether a send of this draft, or of an earlier version, may have gone out. Null: nobody could tell. */
    doubtful: (row: Ref & { unconfirmed: boolean | null }): boolean | null => doubts.has(keyOf(row)) || row.unconfirmed,
    /**
     * What a confirmed second send gives back. Used up while a send with it has no clear
     * outcome, until the draft is read again. A send that certainly didn't go out uses nothing up.
     */
    again(draft: Opened): string | undefined {
      const last = state.sends.get(keyOf(draft));
      const used = last?.draft === draft && (!last.result || last.result.status === 'uncertain');
      return this.doubt(draft) === 'open' && !used && draft.again || undefined;
    },
    /** The files of a draft, as it was when it was read. */
    files: ({ mailboxId, id, version, attachments }: Opened) => filesOf(request, '/drafts', { op: 'file', workspaceId, mailboxId, id, version },
      attachments.map(({ name, size }) => ({ name, bytes: size }))),
    /** The send of this draft that is running, whichever page started it. */
    running: (ref: Ref) => sending.get(keyOf(ref)),
    notify, dismiss,
    /** While a page shows this draft, it says itself how a send ended. */
    watch(ref: Ref) {
      const key = keyOf(ref);
      watched.set(key, (watched.get(key) ?? 0) + 1);
      kept.notices.filter(notice => notice.unsaved === key).forEach(({ id }) => dismiss(id));
      return () => {
        const left = watched.get(key)! - 1;
        if (left) watched.set(key, left); else watched.delete(key);
      };
    },
    /** React may mount the same store twice in development. */
    start() {
      live = true;
      // A send the last store never got the answer to.
      for (const [key, { draft, result }] of [...kept.sends]) if (!result && !sending.has(key)) void track(draft, trace(draft));
    },
    stop() { live = false; reading = undefined; shelf.clear(); controllers.forEach(controller => controller.abort()); },
  };
}
