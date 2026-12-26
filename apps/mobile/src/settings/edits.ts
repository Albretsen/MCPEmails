import { fromByteArray, toByteArray } from 'base64-js';
import { within } from '../approval/memory.ts';
import type { AttachmentInfo, EditAttachment, Upload } from '../approval/attachmentProtocol.ts';
import type { Draft } from '../approval/fixture.ts';
import type { Courier, Outbox } from '../storage/outbox.ts';
import type { Shelf } from '../storage/store.ts';
import type { ApprovalKey } from './allow.ts';
import { canAct, requestKey, reviewDraft, sameRequest, saveEdit, type Unsaved } from './approval.ts';
import type { AppData, ApprovalChange, AttentionItem, DraftFields, HeldEdit, Mailbox } from './contract.ts';

/** Text typed for a request that waits for approval. `item` is the version the editor opened with, `base` the one the next save is about. */
export type RequestTyping = { item: AttentionItem; box: Mailbox; base: AttentionItem; next: Draft;
  /** Added on this phone. What is in them is kept apart. */
  files?: AttachmentInfo[];
  /** It was saved, and the server didn’t take it. Here until the form has said so. */
  why?: Unsaved };

/** A saved edit that the server doesn’t have yet. */
type Edit = { box: Mailbox;
  /** The version it was made from, and the number it has on this phone. */
  item: AttentionItem; shown: number;
  /** Files from this phone are named only. What is in them is kept apart. */
  change: Omit<ApprovalChange, 'draft'> & { draft: DraftFields & { attachments?: AttachmentInfo[] } } };
type Refused = { why: Unsaved; base: AttentionItem };
/** The number of a version here and on the server. */
type Landed = Record<string, { shown: number; real: number } | undefined>;

type Server = {
  /** Exactly as it was last read, also with what has just been decided. */
  data?: AppData;
  /** Nothing says that it is out of date. */
  fresh: boolean;
  act: (change: ApprovalChange) => Promise<boolean>;
  refusal: () => { status: number; reason?: string } | undefined;
  reload: () => Promise<unknown>;
};
export type Picked = { name: string; uri: string; mimeType?: string };
export type Edits = ReturnType<typeof createEdits>;

const kind = 'request';
const numbers = 'copy/edited';
const onPhone = 'local:';

/** The words alone changed. What stays around them stays where it was. */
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
 * Until then the edited version has a number that only this phone knows: between the one it was made from and the next. The
 * server refuses such a number, so nothing can be decided about it by accident. It stays when the server has given the
 * same words a number of its own. For everybody who looks at it here, nothing happened.
 */
export function createEdits({ shelf, outbox, server, read, name }: {
  shelf: Shelf; outbox: Outbox; server: () => Server;
  /** What is in a file somebody picked. */
  read: (uri: string) => Promise<Uint8Array>;
  /** One that nothing else has. */
  name: () => string;
}) {
  const typed = within(shelf, 'typed/');
  const listeners = new Set<() => void>();
  let version = 0;
  const changed = () => { version++; listeners.forEach(notify => notify()); };
  /** An edit that is with the server right now. It takes no other change meanwhile. */
  let running: Promise<boolean> | undefined;
  /** Being read, and not named anywhere yet. */
  const arriving = new Map<string, string>();

  const pending = (key: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) => outbox.find<Edit>(kind, requestKey(key));
  const landed = (key: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) => shelf.get<Landed>(numbers)?.[requestKey(key)];

  const fileKey = ({ id }: Pick<AttachmentInfo, 'id'>) => id.startsWith(onPhone) ? 'file/' + id.slice(onPhone.length) : undefined;
  function tidyFiles() {
    const edits = outbox.snapshot().flatMap(entry => entry.kind === kind ? (entry.value as Edit).change.draft.attachments ?? [] : []);
    const typing = typed.all<RequestTyping>('request/').flatMap(({ files }) => files ?? []);
    return shelf.onlyFiles([...[...edits, ...typing].flatMap(file => fileKey(file) ?? []), ...[...arriving.values()].map(id => 'file/' + id)]);
  }
  async function contents(file: AttachmentInfo): Promise<Upload | undefined> {
    const bytes = await shelf.file(fileKey(file)!);
    return bytes && { name: file.name, mime: file.mime, base64: fromByteArray(bytes) };
  }

  const courier: Courier<Edit, AttentionItem, Refused> = {
    async deliver({ item, shown, box, change }) {
      const { data, fresh } = server();
      if (!data || !fresh) return 'later';
      const { attachments } = change.draft;
      const files = attachments && await Promise.all(attachments.map(async (file): Promise<EditAttachment | undefined> => fileKey(file) ? contents(file) : file));
      if (files?.includes(undefined)) return { refused: { why: 'unknown', base: item } };
      let locked = false;
      const result = await saveEdit({ opened: item, base: item }, reviewDraft(change.draft, box.email), files as EditAttachment[] | undefined, {
        now: () => server().data?.attention.find(row => sameRequest(row, item)),
        async act(next) {
          const { data, act } = server();
          // No longer theirs to change.
          if (data && !canAct(data, next)) { locked = true; return false; }
          try { running = act(next); changed(); return await running; } finally { running = undefined; changed(); }
        },
        refusal: () => locked ? { status: 403 } : server().refusal(),
        reload: () => server().reload(),
      });
      if ('saved' in result) {
        shelf.set(numbers, { ...shelf.get<Landed>(numbers), [requestKey(item)]: { shown, real: result.saved.revision } } satisfies Landed);
        return { done: result.saved };
      }
      return result.why === 'unknown' ? server().refusal() ? 'failed' : 'later' : { refused: result };
    },
    merge: (first, second) => ({ ...second, item: first.item }),
    after: (edit, done) => ({ ...edit, item: done, change: { ...edit.change, draft: { ...edit.change.draft,
      // The server has these files now, and calls them something else.
      ...(edit.change.draft.attachments ? { attachments: edit.change.draft.attachments.map(file =>
        done.draft?.attachments?.find(({ name, mime, size }) => name === file.name && mime === file.mime && size === file.size) ?? file) } : {}) } } }),
    back({ item, box, change }, refused) {
      const old = typed.get<RequestTyping>(requestKey(item));
      // Whatever was typed since holds all of it.
      const next = old?.next ?? reviewDraft(change.draft, box.email);
      const files = [...old?.files ?? [], ...(change.draft.attachments ?? []).filter(file => fileKey(file) && !old?.files?.some(({ name }) => name === file.name))];
      typed.set(requestKey(item), { item, box, base: refused?.base ?? item, next, files: files.filter(file => next.attachments.includes(file.name)),
        why: refused?.why ?? 'unknown' } satisfies RequestTyping);
      changed();
    },
  };

  return {
    /** Brings what waits to the server, until the returned call. */
    start: () => outbox.courier(kind, courier),
    subscribe(listener: () => void) {
      listeners.add(listener);
      const stop = outbox.subscribe(changed);
      return () => { listeners.delete(listener); stop(); };
    },
    version: () => version,
    delivering: () => !!running,

    /** The same answer of the server with every edit in it that was saved here. */
    view(data: AppData): AppData {
      let same = true;
      const attention = data.attention.map(item => {
        if (item.kind !== 'approval' || !item.draft) return item;
        const edit = pending(item);
        const own = landed(item);
        if (!edit && own?.real !== item.revision) return item;
        same = false;
        return edit ? written(item, edit) : { ...item, revision: own!.shown };
      });
      return same ? data : { ...data, attention };
    },
    /** This version by the number the server has for it. For an edit it doesn’t have: the version that was made from. */
    known<Key extends ApprovalKey>(key: Key): Key {
      const edit = pending(key);
      const own = landed(key);
      return edit?.shown === key.revision ? { ...key, revision: edit.item.revision } : own?.shown === key.revision ? { ...key, revision: own.real } : key;
    },

    /** Saves an edit of what is on screen. False: it can’t be changed any more. */
    save(change: ApprovalChange): boolean {
      const { data } = server();
      const item = data?.attention.find(row => sameRequest(row, change));
      const box = data?.mailboxes.find(row => row.id === change.mailboxId);
      if (!data || !item || !box || !change.draft || !canAct(data, { ...change, revision: item.revision })) return false;
      const { attachments, ...draft } = change.draft;
      const files = attachments?.map((file): AttachmentInfo => {
        if ('id' in file) return file;
        const id = name();
        const bytes = toByteArray(file.base64);
        void shelf.putFile('file/' + id, bytes);
        return { id: onPhone + id, name: file.name, mime: file.mime, size: bytes.length };
      });
      const from = pending(item)?.shown ?? item.revision;
      // Another text, another number: halfway to the next whole one.
      const shown = (from + Math.floor(from) + 1) / 2;
      outbox.put(kind, requestKey(item), { item, box, shown, change: { ...change, draft: { ...draft, ...(files ? { attachments: files } : {}) } } } satisfies Edit);
      return true;
    },
    /** Does something with this version once the server has it, by its number there. Never while an edit is on its way.
     * Undefined: the server doesn’t have it, and nothing was done. */
    async after<Key extends ApprovalKey, Result>(keys: Key[], job: (keys: Key[]) => Promise<Result>): Promise<Result | undefined> {
      for (const key of keys) if (pending(key)?.shown === key.revision && !await outbox.settled(kind, requestKey(key))) return;
      while (running) await running.catch(() => {});
      const known = keys.map(this.known);
      if (known.every(key => Number.isInteger(key.revision))) return job(known);
    },

    /** What is in the form of a request, each time that changes. Undefined: there is nothing left to save. `picked`: files that are in it. */
    type(key: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>, typing: Pick<RequestTyping, 'item' | 'box' | 'base' | 'next'> | undefined, picked: Picked[] = []) {
      const place = requestKey(key);
      const had = typed.get<RequestTyping>(place)?.files ?? [];
      if (!typing) {
        typed.set(place, undefined);
        if (had.length) void tidyFiles();
        return;
      }
      const { item, box, base, next } = typing;
      const files = had.filter(file => next.attachments.includes(file.name));
      typed.set(place, { item, box, base, next, files } satisfies RequestTyping);
      for (const { name: title, uri, mimeType } of picked) {
        if (arriving.has(uri) || files.some(file => file.name === title)) continue;
        const id = name();
        arriving.set(uri, id);
        void read(uri).then(async bytes => {
          await shelf.putFile('file/' + id, bytes);
          // It is in the form from here on. Before that a file could be named that isn’t there.
          const now = typed.get<RequestTyping>(place);
          if (now?.next.attachments.includes(title)) typed.set(place, { ...now, files: [...now.files ?? [], { id: onPhone + id, name: title, mime: mimeType || 'application/octet-stream', size: bytes.length }] } satisfies RequestTyping);
        }).catch(() => {}).finally(() => { arriving.delete(uri); changed(); });
      }
    },
    /** What is in a file that is only on this phone. Undefined: ask the server. */
    file: (file: AttachmentInfo | undefined) => file && fileKey(file) ? contents(file) : undefined,

    /** Text that came back, for a request nobody has opened since. */
    returned: () => typed.all<RequestTyping>('request/').filter(typing => typing.why),
    /** Drops what was typed for a request that no longer waits. Not while somebody has its page `open`, or still has to hear why it wasn’t saved. */
    tidy(data: AppData, open: (key: ApprovalKey) => boolean) {
      const waits = (key: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) => data.attention.some(item => sameRequest(item, key));
      for (const { item, why } of typed.all<RequestTyping>('request/')) if (!why && !waits(item) && !pending(item) && !open(item)) typed.set(requestKey(item), undefined);
      const all = Object.entries(shelf.get<Landed>(numbers) ?? {});
      const left = all.filter(([place]) => data.attention.some(item => item.kind === 'approval' && requestKey(item) === place));
      if (left.length < all.length) shelf.set(numbers, left.length ? Object.fromEntries(left) : undefined);
      return tidyFiles();
    },
  };
}
