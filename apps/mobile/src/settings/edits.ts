import { fromByteArray, toByteArray } from 'base64-js';
import type { AttachmentInfo, EditAttachment, Upload } from '../approval/attachmentProtocol.ts';
import type { Draft } from '../approval/fixture.ts';
import { within } from '../approval/memory.ts';
import type { Courier, Outbox } from '../storage/outbox.ts';
import type { Shelf } from '../storage/store.ts';
import { AccountAccessLost, hasStatus } from '../auth/accountTransport.ts';
import type { ApprovalKey } from './allow.ts';
import { canAct, confirmed, requestKey, reviewDraft, sameRequest, saveEdit, type Unsaved } from './approval.ts';
import type { AppData, ApprovalChange, AttentionItem, DraftFields, HeldEdit, Mailbox } from './contract.ts';
import { activityEntry } from './recovery.ts';

/** Text typed for a request that waits for approval. `item` is the version the editor opened with, `base` the one the next save is about. */
export type RequestTyping = { item: AttentionItem; box: Mailbox; base: AttentionItem; next: Draft;
  /** It was saved before, with these files from this phone. What is in them is kept apart. */
  files?: AttachmentInfo[];
  /** The server didn’t take it. Here until somebody has been told. */
  why?: Unsaved };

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

type Ports = {
  shelf: Shelf; outbox: Outbox;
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
const onPhone = 'local:';
const fileKey = ({ id }: AttachmentInfo) => id.startsWith(onPhone) ? 'file/' + id.slice(onPhone.length) : undefined;

/** Only the words changed. What stands around them stays where it was. */
function around(whole: string, { body, signature, quote }: HeldEdit, words: string) {
  const at = body ? whole.indexOf(body) : -1;
  return at < 0 ? [words, signature, quote].filter(Boolean).join('\n\n') : whole.slice(0, at) + words + whole.slice(at + body.length);
}
function written(item: AttentionItem, { shown, change: { draft } }: Edit): AttentionItem {
  const { edit } = item;
  const { subject, body, to, cc, bcc, sendAt, attachments } = draft;
  return { ...item, revision: shown, subject, recipients: to, ...(edit ? { edit: { ...edit, body } } : {}),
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
export function createEdits({ shelf, outbox, name, data, refresh, load, change: tell }: Ports) {
  const typed = within(shelf, 'typed/');
  const listeners = new Set<() => void>();
  let version = 0;
  const changed = () => { version++; listeners.forEach(notify => notify()); };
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

  function tidyFiles() {
    const edits = outbox.snapshot().flatMap(entry => entry.kind === kind ? (entry.value as Edit).change.draft.attachments ?? [] : []);
    const typing = typed.all<RequestTyping>('request/').flatMap(({ files }) => files ?? []);
    return shelf.onlyFiles([...edits, ...typing].flatMap(file => fileKey(file) ?? []));
  }
  async function contents(file: AttachmentInfo): Promise<Upload | undefined> {
    const bytes = await shelf.file(fileKey(file)!);
    return bytes && { name: file.name, mime: file.mime, base64: fromByteArray(bytes) };
  }

  const courier: Courier<Edit, AttentionItem, Refused> = {
    async deliver({ item, shown, box, change }) {
      const { attachments } = change.draft;
      const files = attachments && await Promise.all(attachments.map(async (file): Promise<EditAttachment | undefined> => fileKey(file) ? contents(file) : file));
      const lost = attachments?.filter((_, i) => !files![i]);
      if (lost?.length) return { refused: { why: 'unknown', base: item, lost } };
      const latest = data();
      if (!latest) return 'later';
      const server = { latest, fresh: false, refusal: undefined as { status: number; reason?: string } | undefined };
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
            return confirmed(server.latest, next);
          } catch (error) {
            if (hasStatus(error) && !(error instanceof AccountAccessLost)) server.refusal = error;
            return false;
          }
        },
        refusal: () => server.refusal,
        reload: () => read().catch(() => {}),
      });
      let result = await attempt();
      // What the app knew can be old, and what looks like somebody else’s words can be these, from a try that got no
      // answer. So nobody gets a text back before a fresh answer says the same.
      if ('why' in result && result.why !== 'unknown') {
        if (!server.fresh && !await read().then(() => true, () => false)) return 'later';
        result = await attempt();
      }
      if ('saved' in result) {
        shelf.set(numbers, { ...shelf.get<Landed>(numbers), [requestKey(item)]: { shown, now: result.saved } } satisfies Landed);
        void refresh();
        return { done: result.saved };
      }
      if (result.why === 'unknown') return server.refusal ? 'failed' : 'later';
      await refresh();
      return { refused: result };
    },
    merge: (first, second) => ({ ...second, item: first.item }),
    after: (edit, done) => {
      const { attachments } = edit.change.draft;
      // The server has these files now, and calls them something else.
      const there = attachments?.map(file => fileKey(file) && done.draft?.attachments?.find(({ name, mime, size }) =>
        name === file.name && mime === file.mime && size === file.size) || file);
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
      const files = attachments?.map((file): AttachmentInfo => {
        if ('id' in file) return file;
        const id = name();
        const bytes = toByteArray(file.base64);
        void shelf.putFile('file/' + id, bytes);
        return { id: onPhone + id, name: file.name, mime: file.mime, size: bytes.length };
      });
      outbox.put(kind, requestKey(item), { item, box,
        // Other words, another number.
        shown: (pending(item)?.shown ?? item.revision) + 1 / 1024,
        change: { ...change, draft: { ...draft, ...(files ? { attachments: files } : {}) } } } satisfies Edit);
      return true;
    },
    /** What is in a file that only this phone has. Undefined: ask the server. */
    file: (file: AttachmentInfo) => fileKey(file) ? contents(file) : undefined,

    /** Text that came back, and nobody has been told yet. */
    returned: () => typed.all<RequestTyping>('request/').filter(({ why }) => why),
    /** Somebody has. The text waits in its form, for as long as there is something to save it to. */
    told(key: Name) {
      const { why, ...typing } = typed.get<RequestTyping>(requestKey(key)) ?? {};
      if (!why) return;
      typed.set(requestKey(key), typing);
      changed();
    },
    /**
     * With each answer of the server. Typed text goes along to the request that replaced its own, and is dropped once
     * nothing is left that it could be saved to: not while somebody has its page `open`, or still has to hear about it.
     */
    tidy(data: AppData, open: (key: Name) => boolean) {
      const waits = (key: Name) => data.attention.some(item => sameRequest(item, key));
      for (const typing of typed.all<RequestTyping>('request/')) {
        const { item, why } = typing;
        if (waits(item) || pending(item) || open(item)) continue;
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
