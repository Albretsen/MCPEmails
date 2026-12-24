import { addresses } from '../approval/addressUtils.ts';
import { hasStatus, NotAsked } from '../auth/accountTransport.ts';
import { parseDiscarded, parseListing, parseReading, parseReply, parseSaving, parseSending,
  type Discarded, type Failed, type Listed, type Opened, type Reading, type Ref, type Saving, type Sending } from './contract.ts';

export type Request = (path: string, options?: { method?: 'POST'; body?: unknown; signal?: AbortSignal }) => Promise<unknown>;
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
};
/** `latest`: what the mailbox holds now, when it was asked after the save. */
export type Edited = { status: 'saved'; draft: Opened | null }
  | { status: Exclude<Saving['status'], 'saved' | 'failed'> | 'replaced' | Failed['reason']; latest?: Reading };
export type Change = { to: string[]; cc: string[]; bcc: string[]; subject: string; body?: string };
export type DraftStore = ReturnType<typeof createDrafts>;

export const keyOf = ({ mailboxId, id }: Ref) => mailboxId + '\n' + id;
// Longer than the server waits for the mailbox, so its answer always comes first.
const patience = { list: 65000, read: 45000, save: 95000, send: 90000, discard: 105000 };
const empty: State = { drafts: undefined, failed: [], cursor: null, query: '', refreshing: false, stale: false, loadingMore: false, moreFailed: false };
/** Coming back to the list within this time doesn't ask every mailbox again. */
export const fresh = 60000;
const batch = 25;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Text typed for `before` can be saved to `now`. Not when another part is kept: words could be sent twice or left out. */
function sameParts(before: Opened, now: Opened) {
  const kept = ({ from, attachments, edit, text }: Opened) =>
    [from, attachments, edit && [edit.signature, edit.quote, edit.body === null ? text : '']];
  return !!now.edit && now.canEdit && same(kept(before), kept(now));
}
const bare = (list: string[]) => list.flatMap(addresses).map(address => address.toLowerCase());
/** The mailbox already holds this change: an earlier save landed and only its answer was lost. */
const holds = ({ to, cc, bcc, subject, edit }: Opened, change: Change) =>
  same([to, cc, bcc].map(bare), [change.to, change.cc, change.bcc].map(bare)) &&
  subject === change.subject && (change.body === undefined || edit?.body?.trimEnd() === change.body.trimEnd());

// One per signed-in account and workspace. The list is only as true as the last
// read. A draft that is opened, saved or sent is read from the mailbox again.
export function createDrafts(request: Request, workspaceId: string, now = Date.now) {
  let state = empty;
  let live = true;
  const listeners = new Set<() => void>();
  const controllers = new Set<AbortController>();
  const set = (change: Partial<State>) => {
    if (!live) return;
    state = { ...state, ...change };
    listeners.forEach(notify => notify());
  };

  async function call(op: keyof typeof patience, args: object) {
    const controller = new AbortController();
    controllers.add(controller);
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
    set({ drafts: state.drafts?.filter(row => !keys.has(keyOf(row))) });
  }

  // An uncertain send is remembered for as long as the app runs, so opening the
  // draft again doesn't make it look unsent.
  const unsure = new Set<string>();
  const sending = new Map<string, Promise<Sending>>();

  async function read(ref: Ref): Promise<Reading> {
    const reply = parseReading(await call('read', { mailboxId: ref.mailboxId, id: ref.id }));
    if (reply.status !== 'ok' && reply.status !== 'failed') leave([ref]);
    // The server remembers it too, also after the app was closed.
    if (reply.status === 'ok' && reply.draft.unconfirmed) unsure.add(keyOf(reply.draft));
    return reply;
  }

  function written(draft: Opened, next: Opened | null) {
    changes++;
    if (next && unsure.has(keyOf(draft))) unsure.add(keyOf(next));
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

  /** Sends the version on screen. Asked once: a lost answer is never asked again by itself. */
  function send(draft: Opened, sendAnyway = false): Promise<Sending> {
    const key = keyOf(draft);
    const current = sending.get(key);
    if (current) return current;
    const { mailboxId, id, version } = draft;
    const work = (async (): Promise<Sending> => {
      let result: Sending;
      try {
        result = parseSending(await call('send', { mailboxId, id, version, ...(sendAnyway ? { sendAnyway } : {}) }));
      } catch (error) {
        // Turned away before the mailbox was asked. Everything else may have been sent.
        const refused = error instanceof NotAsked || (hasStatus(error) && error.status >= 400 && error.status < 500 && error.status !== 408);
        result = refused ? { status: 'refused', reason: 'unavailable' } : { status: 'uncertain' };
      } finally { sending.delete(key); }
      if (result.status === 'uncertain') unsure.add(key);
      if (result.status === 'sent' || result.status === 'held' || result.status === 'gone') leave([draft]);
      return result;
    })();
    sending.set(key, work);
    return work;
  }

  /** A few at a time. What changed since it was shown stays. What isn't confirmed counts as not discarded, and the list is read again. */
  async function discard(refs: (Opened | Listed)[]): Promise<Discarded[]> {
    const items = refs.map(row => ({ mailboxId: row.mailboxId, id: row.id, ...('version' in row ? { version: row.version } : { writtenAt: row.writtenAt }) }));
    const results = new Map<string, Discarded>(refs.map(({ mailboxId, id }) => [keyOf({ mailboxId, id }), { mailboxId, id, status: 'failed' }]));
    try {
      for (let at = 0; at < items.length; at += batch) {
        const part = parseDiscarded(await call('discard', { items: items.slice(at, at + batch) }));
        for (const row of part) if (results.has(keyOf(row))) results.set(keyOf(row), row);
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
    /** When the list comes into view. */
    visit() { if (!state.drafts || state.stale || now() - readAt > fresh) void refresh(false); },
    unsure: (ref: Ref) => unsure.has(keyOf(ref)),
    /** React may mount the same store twice in development. */
    start() { live = true; },
    stop() { live = false; reading = undefined; controllers.forEach(controller => controller.abort()); },
  };
}
