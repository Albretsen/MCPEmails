import { fileOf, onPhone, type AttachmentInfo, type EditAttachment } from '../approval/attachmentProtocol.ts';
import type { Draft } from '../approval/fixture.ts';
import { within, type Known } from '../approval/memory.ts';
import { AccountAccessLost, hasStatus, NotOurs } from '../auth/accountTransport.ts';
import { t } from '../i18n/index.ts';
import type { Courier, Outbox } from '../storage/outbox.ts';
import type { Shelf } from '../storage/store.ts';
import type { Undo } from '../ui/undo.ts';
import { approvalKey, type ApprovalKey } from './allow.ts';
import { canAct, confirmed, requestKey, reviewDraft, sameRequest, saveEdit, unsavedMessage, type Unsaved } from './approval.ts';
import type { AppData, ApprovalChange, AttentionItem, DraftFields, HeldEdit, Mailbox } from './contract.ts';
import { activityEntry } from './recovery.ts';

/** Text typed for a request that waits for approval. `item` is the version the editor opened with, `base` the one the next save is about. */
export type RequestTyping = { item: AttentionItem; box: Mailbox; base: AttentionItem;
  /** What is in its `files` is kept apart. */
  next: Draft;
  /** It was saved before, with these files from this phone. */
  files?: AttachmentInfo[];
  /** The server didn’t take it. Here until somebody has been told. */
  why?: Unsaved;
  /** A conflict stays unresolved even after its notification is dismissed. */
  blocked?: Unsaved;
  /** Inline edits can advance the base as earlier keystrokes are saved. */
  inline?: true };

type Name = Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>;
/** A saved edit that the server doesn’t have yet. */
type Edit = { box: Mailbox;
  /** The version it was made from, and the number it has on this phone. */
  item: AttentionItem; shown: number;
  /** Files from this phone are named only. What is in them is kept apart. */
  change: Omit<ApprovalChange, 'draft'> & { draft: DraftFields & { attachments?: AttachmentInfo[] } } };
type Refused = { why: Unsaved; base: AttentionItem;
  /** Files that are no longer on this phone. */
  lost?: AttachmentInfo[] };
/** The last edit from this phone that the server took: its number here, and the request as it was then. */
type Landed = Record<string, { shown: number; now: AttentionItem } | undefined>;

/** The files somebody adds are copies in the app's cache, where the form and the viewer read them. The phone may empty it
 * whenever it likes, and it isn't encrypted. */
export type Copies = {
  has: (uri: string) => boolean;
  read: (uri: string) => Promise<Uint8Array>;
  /** Makes one again, where it was. */
  write: (uri: string, bytes: Uint8Array) => Promise<void>;
  drop: (uri: string) => void;
  /** For whoever shows a file (files/loader.ts): it is here, and it has another key now. */
  put: (key: string, name: string, bytes: Uint8Array) => void;
  also: (from: string, to: string) => void;
};
/** For as long as the app runs, whichever screens come and go: the pages that are open, and the added files that are kept. */
type Working = { pages: Map<string, number>; added: Map<string, Promise<boolean>> };

type Ports = {
  shelf: Shelf; outbox: Outbox; copies: Copies;
  /** One that nothing else has. */
  name: () => string;
  /** The account as the app last read it, also with what has just been decided. */
  data: () => AppData | undefined;
  /** Has the app read it again. */
  refresh: () => Promise<unknown>;
  /** Both ask the server and give the whole account. They still can right after the app was left. */
  load: () => Promise<AppData>;
  change: (change: ApprovalChange) => Promise<AppData>;
};
export type Edits = ReturnType<typeof createEdits>;

const kind = 'request';
const numbers = 'copy/edited';
const fileKey = ({ id }: AttachmentInfo) => id.startsWith(onPhone) ? 'file/' + id.slice(onPhone.length) : undefined;
/** Each copy is alone in its folder, and an update of the app moves only what is above that. */
const addedKey = (uri: string) => 'file/' + uri.split('/').slice(-2).join('/');

/** Only the words changed. What stands around them stays where it was. */
function around(whole: string, { body, signature, quote }: HeldEdit, words: string) {
  const at = body ? whole.indexOf(body) : -1;
  return at < 0 ? [words, signature, quote].filter(Boolean).join('\n\n') : whole.slice(0, at) + words + whole.slice(at + body.length);
}
function written(item: AttentionItem, { shown, change: { draft } }: Edit): AttentionItem {
  // How it looks is only known for the words the server has.
  const { edit, formatted: _, ...rest } = item;
  const { subject, body, to, cc, bcc, sendAt, attachments } = draft;
  return { ...rest, revision: shown, subject, recipients: to, ...(edit ? { edit: { ...edit, body } } : {}),
    draft: { ...item.draft!, subject, to, cc, bcc, sendAt, body: edit ? around(item.draft!.body, edit, body) : body, ...(attachments ? { attachments } : {}) } };
}

/**
 * Edits of requests, from the moment somebody saves one. The page shows the new text at once, and the outbox brings it to
 * the server, always as a change of the version it was made from.
 *
 * Until then the edited version has a number that only this phone knows: a little more than the one it was made from. The
 * server refuses a number that isn't whole, so nothing can be decided about it by accident. It stays when the server has
 * given the same words a number of its own: for everybody who looks at it here, nothing happened.
 */
export function createEdits({ shelf, outbox, copies, name, data, refresh, load, change: tell }: Ports) {
  const typed = within(shelf, 'typed/');
  const { pages, added } = shelf.get<Working>('edits') ?? { pages: new Map(), added: new Map() } satisfies Working;
  shelf.set('edits', { pages, added });
  const listeners = new Set<() => void>();
  let version = 0;
  const changed = () => { version++; listeners.forEach(notify => notify()); };
  // The manual editor forgot a dismissed conflict but kept the other person's revision as the
  // next save's base. Require an explicit retry before inline autosave can replace that version.
  function restoreConflicts(saved: Known) {
    for (const typing of saved.all<RequestTyping>('request/')) {
      const { item, base, inline, why, blocked } = typing;
      if (inline || why || blocked || !item || !base || item.revision === base.revision) continue;
      const key = requestKey(item);
      // A slow restore must leave anything written since opening the page alone.
      if (typed.get(key) === typing) typed.set(key, { ...typing, blocked: 'changed' } satisfies RequestTyping);
    }
  }
  restoreConflicts(typed);
  typed.late?.(came => { restoreConflicts(came); changed(); });
  const views = new WeakMap<AppData, { version: number; view: AppData }>();

  const pending = (key: Name) => outbox.find<Edit>(kind, requestKey(key));
  const landed = (key: Name) => shelf.get<Landed>(numbers)?.[requestKey(key)];
  /** The request in this answer, which can be from before an edit that the server has taken since. */
  function newest(item: AttentionItem) {
    const own = landed(item);
    return own && own.now.revision > item.revision ? own.now : item;
  }
  function find(data: AppData | undefined, key: Name) {
    const item = data?.attention.find(row => sameRequest(row, key) && row.draft);
    return item && newest(item);
  }
  /** This version by the number the server has for it. For an edit it doesn’t have: the version that was made from. */
  function known<Key extends ApprovalKey>(key: Key): Key {
    const edit = pending(key);
    const own = landed(key);
    return edit?.shown === key.revision ? { ...key, revision: edit.item.revision } : own?.shown === key.revision ? { ...key, revision: own.now.revision } : key;
  }

  /** The files that some text still needs. */
  function wanted() {
    const edits = outbox.snapshot().flatMap(entry => entry.kind === kind ? (entry.value as Edit).change.draft.attachments ?? [] : []);
    const typing = typed.all<RequestTyping>('request/');
    return [...[...edits, ...typing.flatMap(({ files }) => files ?? [])].flatMap(file => fileKey(file) ?? []),
      ...typing.flatMap(({ next }) => next.files ?? []).map(({ uri }) => addedKey(uri))];
  }
  /** Nothing of a file stays once the text it was added to is saved or thrown away. */
  function tidyFiles() {
    const now = wanted();
    for (const key of added.keys()) if (!now.includes(key)) added.delete(key);
    return shelf.onlyFiles(wanted);
  }

  const courier: Courier<Edit, AttentionItem, Refused> = {
    async deliver({ item, shown, box, change }) {
      const { attachments } = change.draft;
      const files = attachments && await Promise.all(attachments.map(async (file): Promise<EditAttachment | undefined> => {
        const key = fileKey(file);
        if (!key) return file;
        const bytes = await shelf.file(key);
        return bytes && { name: file.name, mime: file.mime, bytes };
      }));
      const lost = attachments?.filter((_, i) => !files![i]);
      if (lost?.length) return { refused: { why: 'unknown', base: item, lost } };
      const latest = data();
      if (!latest) return 'later';
      const server = { latest, fresh: false, refusal: undefined as { status: number; reason?: string } | undefined, inBetween: false,
        /** What it has now is this version with this change, and nobody else was in between. */
        exact: false };
      const read = () => load().then(latest => { Object.assign(server, { latest, fresh: true }); });
      const now = () => find(server.latest, item);
      const attempt = () => saveEdit({ opened: item, base: item }, reviewDraft(change.draft, box.email), files as EditAttachment[] | undefined, {
        now,
        async act(next) {
          server.refusal = undefined;
          // No longer theirs to change.
          if (!canAct({ ...server.latest, attention: [now()!] }, next)) { server.refusal = { status: 403 }; return false; }
          try {
            server.latest = await tell(next);
            server.exact = next.revision === item.revision && now()?.revision === item.revision + 1;
            // A successful edit can be followed by a peer write before the account snapshot arrives.
            // A held mailbox draft advances once to claim it and again to save it.
            const expected = next.revision + (item.saved ? 2 : 1);
            return now()?.revision === expected && confirmed(server.latest, next);
          } catch (error) {
            if (hasStatus(error) && !(error instanceof AccountAccessLost)) server.refusal = error;
            server.inBetween = error instanceof NotOurs;
            return false;
          }
        },
        refusal: () => server.refusal,
        reload: () => read().catch(() => {}),
      });
      let result = await attempt();
      // What the app knew can be old, and what looks like somebody else’s words can be these, from a try that got no
      // answer. So nobody gets a text back before a fresh answer says the same. Too large is too large for any version.
      if ('why' in result && result.why !== 'unknown' && result.why !== 'too_large') {
        if (!server.fresh && !await read().then(() => true, () => false)) return 'later';
        result = await attempt();
      }
      if ('saved' in result) {
        // The same files in the same order. Those that are on the phone don't have to be fetched again.
        if (server.exact) (attachments?.length ? attachments : item.files ?? []).forEach((file, i) =>
          copies.also(fileOf(approvalKey(item), 'id' in file ? file.id : i), fileOf(approvalKey(result.saved), result.saved.draft?.attachments?.[i]?.id ?? i)));
        shelf.set(numbers, { ...shelf.get<Landed>(numbers), [requestKey(item)]: { shown, now: result.saved } } satisfies Landed);
        void refresh();
        return { done: result.saved };
      }
      if (result.why === 'unknown') return server.refusal || server.inBetween ? 'failed' : 'later';
      await refresh();
      return { refused: result };
    },
    merge: (first, second) => ({ ...second, item: first.item }),
    after: (edit, done, first) => {
      const { attachments } = edit.change.draft;
      // The server has the files of the first one now, in the same order. It names a file by its place in one version, so
      // also those it had before are called something else once one is taken out.
      const had = first.change.draft.attachments ?? [];
      const there = attachments?.map(file => done.draft?.attachments?.[had.findIndex(({ id }) => id === file.id)] ?? file);
      return { ...edit, item: done, change: { ...edit.change, draft: { ...edit.change.draft, ...(there ? { attachments: there } : {}) } } };
    },
    back({ item, box, change }, refused) {
      const old = typed.get<RequestTyping>(requestKey(item));
      // What was typed since then was typed on top of it.
      const next = old?.next ?? reviewDraft(change.draft, box.email);
      const files = [...old?.files ?? [], ...(change.draft.attachments ?? []).filter(fileKey)].filter((file, i, all) =>
        next.attachments.includes(file.name) && all.findIndex(({ id }) => id === file.id) === i && !refused?.lost?.some(({ id }) => id === file.id));
      typed.set(requestKey(item), { item, box, base: refused?.base ?? item, next, files, why: refused?.why ?? 'unknown' } satisfies RequestTyping);
      changed();
    },
  };

  return {
    known,
    pending: (key: Name) => !!pending(key),
    /** Brings what waits to the server, until the returned call. */
    start() {
      const stop = outbox.subscribe(changed);
      const leave = outbox.courier(kind, courier);
      return () => { stop(); leave(); };
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    version: () => version,

    /** The same answer of the server, with every edit in it that was saved here. */
    view(data: AppData): AppData {
      const last = views.get(data);
      if (last?.version === version) return last.view;
      let same = true;
      const attention = data.attention.map(item => {
        if (item.kind !== 'approval' || !item.draft) return item;
        const now = newest(item);
        const edit = pending(item);
        const own = landed(item);
        if (!edit && own?.now.revision !== now.revision) return item;
        same = false;
        return edit ? written(now, edit) : { ...now, revision: own!.shown };
      });
      const view = same ? data : { ...data, attention };
      views.set(data, { version, view });
      return view;
    },
    /** This version by the number it has here, once it was edited: a notification only knows the server’s. */
    here<Key extends ApprovalKey>(key: Key): Key {
      const edit = pending(key);
      const own = landed(key);
      const { revision } = key;
      return { ...key, revision: edit?.item.revision === revision ? edit.shown : own?.now.revision === revision ? own.shown
        // An edit that the server didn’t take has no number any more. Its page shows what it was made from.
        : edit?.shown === revision || own?.shown === revision ? revision : Math.floor(revision) };
    },
    /** The same words as the server has them, once it does. Undefined: it didn’t take them, or they were changed again. */
    async arrived(item: AttentionItem): Promise<AttentionItem | undefined> {
      for (let edit = pending(item); edit; edit = pending(item)) {
        if (edit.shown !== item.revision) return;
        await new Promise<void>(resolve => {
          const stop = outbox.subscribe(() => { if (pending(item) !== edit) { stop(); resolve(); } });
        });
      }
      const now = known(item);
      return Number.isInteger(now.revision) ? now : undefined;
    },

    /** Saves an edit of what is on screen. False: it can’t be changed any more. */
    save(change: ApprovalChange): boolean {
      const latest = data();
      const item = find(latest, change);
      const box = latest?.mailboxes.find(row => row.id === change.mailboxId);
      if (!latest || !item || !box || !change.draft || !canAct({ ...latest, attention: [item] }, { ...change, revision: item.revision })) return false;
      const { attachments, ...draft } = change.draft;
      // The page can have been drawn before the last edit arrived, when these files were still called something else.
      const there = [...pending(item)?.change.draft.attachments ?? [], ...item.draft!.attachments ?? []];
      const files = attachments?.map((file): AttachmentInfo => {
        if ('id' in file) return there.find(({ name }) => name === file.name) ?? file;
        const id = name();
        void shelf.putFile('file/' + id, file.bytes);
        copies.put(onPhone + id, file.name, file.bytes);
        return { id: onPhone + id, name: file.name, mime: file.mime, size: file.bytes.length };
      });
      outbox.put(kind, requestKey(item), { item, box,
        // Other words, another number.
        shown: (pending(item)?.shown ?? item.revision) + 1 / 1024,
        change: { ...change, draft: { ...draft, ...(files ? { attachments: files } : {}) } } } satisfies Edit);
      return true;
    },
    /** What is in a file that only this phone has. Undefined: ask the server. */
    file(file: AttachmentInfo) {
      const key = fileKey(file);
      return key ? shelf.file(key) : undefined;
    },

    /** What somebody has typed and not saved yet, with the files they added. Nothing: they are done with it. */
    keep(key: Name, typing: Pick<RequestTyping, 'item' | 'box' | 'base' | 'next' | 'blocked'> | undefined) {
      const before = typed.get<RequestTyping>(requestKey(key));
      typed.set(requestKey(key), typing && { ...typing, inline: true, files: before?.files, why: before?.why } satisfies RequestTyping);
      const files = typing?.next.files ?? [];
      if (typing ? before?.next.files?.some(({ uri }) => !files.some(file => file.uri === uri)) : before) void tidyFiles();
      for (const { uri } of files) {
        const key = addedKey(uri);
        if (added.has(key)) continue;
        // It can have been taken out again by the time it is read.
        added.set(key, copies.read(uri).then(async bytes => {
          if (!added.has(key)) return false;
          await shelf.putFile(key, bytes);
          return true;
        }).catch(() => { added.delete(key); return false; }));
      }
    },
    /** The page of a request, from the moment it is drawn. While it is open, the files somebody added are where its form
     * reads them. After that they are only kept here. */
    page(key: Name) {
      const place = requestKey(key);
      pages.set(place, (pages.get(place) ?? 0) + 1);
      const files = () => typed.get<RequestTyping>(place)?.next.files ?? [];
      const gone = () => files().filter(({ uri }) => !copies.has(uri));
      return {
        /** False: they have to be brought back before the form opens. */
        ready: !gone().length,
        async bringBack() {
          for (const { uri } of gone()) {
            const bytes = await shelf.file(addedKey(uri));
            if (!bytes) continue;
            await copies.write(uri, bytes).catch(() => {});
            added.set(addedKey(uri), Promise.resolve(true));
          }
        },
        async close() {
          pages.set(place, pages.get(place)! - 1);
          for (const { uri } of files()) {
            const safe = await (added.get(addedKey(uri)) ?? shelf.file(addedKey(uri)).then(Boolean));
            // Somebody can have opened it again.
            if (safe && !pages.get(place)) copies.drop(uri);
          }
        },
      };
    },

    /** Text that came back, and nobody has been told yet. */
    returned: () => typed.all<RequestTyping>('request/').filter(({ why }) => why),
    /** Somebody has. The text waits in its form, for as long as there is something to save it to. */
    told(key: Name) {
      const { why, ...typing } = typed.get<RequestTyping>(requestKey(key)) ?? {};
      if (!why) return;
      typed.set(requestKey(key), { ...typing, blocked: why });
      changed();
    },
    /**
     * With each answer of the server. Typed text goes along to the request that replaced its own, and is dropped once
     * nothing is left that it could be saved to: not while its page is open, or somebody still has to hear about it.
     */
    tidy(data: AppData) {
      const waits = (key: Name) => data.attention.some(item => sameRequest(item, key));
      for (const typing of typed.all<RequestTyping>('request/')) {
        const { item, why } = typing;
        if (waits(item) || pending(item) || pages.get(requestKey(item))) continue;
        const entry = activityEntry(data, { ...item, kind: 'approval' });
        const next = entry?.renewedAs && data.attention.find(row => row.kind === 'approval' && row.id === entry.renewedAs && row.draft);
        if (next && !typed.get(requestKey(next)))
          typed.set(requestKey(next), { ...typing, item: next, base: next, why: why && 'changed' } satisfies RequestTyping);
        if (next || !why && entry?.status !== 'expired') typed.set(requestKey(item), undefined);
      }
      const all = Object.entries(shelf.get<Landed>(numbers) ?? {});
      const left = all.filter(([place]) => data.attention.some(item => item.kind === 'approval' && requestKey(item) === place));
      if (left.length < all.length) shelf.set(numbers, left.length ? Object.fromEntries(left) : undefined);
      return tidyFiles();
    },
  };
}

/** Why a text came back, on a card. The text itself waits in its form. */
export function returnedText(why: Unsaved) {
  const [reason] = unsavedMessage(why === 'changed' ? 'replaced' : why);
  return t('Couldn’t save your changes') + (why === 'unknown' ? '' : '\n' + reason);
}

/** Says that a text came back while its page isn't on screen: one card for each, until somebody has seen it. */
export function tellReturned(edits: Pick<Edits, 'returned' | 'told' | 'subscribe'>, undo: Pick<Undo, 'tell' | 'dismiss'>, page: {
  /** It is on screen, and says so itself. */
  shows: (item: AttentionItem) => boolean;
  /** It was approved or rejected with this text, and the card of that says what became of it. */
  decided: (item: AttentionItem) => boolean;
  open: (item: AttentionItem) => void;
}) {
  const cards = new Map<string, number | undefined>();
  function look() {
    const back = edits.returned();
    for (const [key, card] of cards) {
      if (back.some(({ item }) => requestKey(item) === key)) continue;
      cards.delete(key);
      if (card) undo.dismiss(card);
    }
    for (const { item, next, why } of back) {
      const key = requestKey(item);
      if (cards.has(key) || page.shows(item)) continue;
      cards.set(key, page.decided(item) ? undefined : undo.tell({ title: next.title, message: returnedText(why!), failed: true,
        open: () => page.open(item), closed: () => edits.told(item) }));
    }
  }
  look();
  return edits.subscribe(look);
}
