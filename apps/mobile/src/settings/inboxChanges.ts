import { hasStatus } from '../auth/accountTransport.ts';
import type { Answer, Courier, Outbox } from '../storage/outbox.ts';
import { validPreferences, type AppData, type Mailbox, type NotificationPreferences } from './contract.ts';
import type { InboxChange } from './presentation.ts';

type Fields = Partial<NotificationPreferences & { name: string }>;
/** The fields that were changed, and what stood there before. */
type Change = { id: string; email: string; from: Fields; next: Fields };
/** `gone`: the inbox itself. `other`: the same was changed somewhere else, or the server doesn’t take it. */
type Why = 'gone' | 'other';
type Ports = {
  outbox: Outbox;
  /** The account as the app last read it. */
  account: () => AppData | undefined;
  /** The same, unless something says that it may be out of date. */
  fresh: () => AppData | undefined;
  /** These ask the server, and still can right after the app was left. */
  load: () => Promise<AppData>;
  notify: (id: string, next: NotificationPreferences) => Promise<AppData>;
  rename: (id: string, name: string, previous: string) => Promise<unknown>;
  /** The newest answer, for the screen. */
  show: (data: AppData) => void;
  /** The server didn’t take it, and the screen shows again what it has. */
  back: (box: Pick<Mailbox, 'id' | 'email'>, next: Fields) => void;
};

const kind = 'inbox';
/** Where a name that isn’t saved yet is kept, among everything else somebody has typed. */
export const senderKey = ({ id }: Pick<Mailbox, 'id'>) => 'sender/' + id;
/** As the server writes it: one line, and nothing that means something else in the From line of an email. */
const oneLine = (name: string) => name.replace(/[\x00-\x1F\x7F-\x9F<>]/g, '').replace(/\s+/g, ' ').trim();

const fieldsOf = ({ notifications, displayName }: Mailbox): Record<string, unknown> => ({ ...notifications, name: displayName ?? '' });
const has = (box: Mailbox, fields: Fields) => Object.entries(fields).every(([key, value]) => fieldsOf(box)[key] === value);
function written(box: Mailbox, { name, ...notifications }: Fields): Mailbox {
  return { ...box, displayName: name === undefined ? box.displayName : name || undefined, notifications: { ...box.notifications, ...notifications } };
}
export function validSelection(next: NotificationPreferences) {
  return validPreferences(next) && (next.quietStart === null || next.quietStart !== next.quietEnd);
}

/**
 * Changes of an inbox that show at once and that the server gets afterwards, also when there is no connection for a while
 * (storage/outbox.ts). Only the fields somebody changed are written, over whatever else the inbox has by then.
 *
 * Whether emails go out without asking is not among them. Until the server has that, it isn’t so (ruleWriter.ts).
 */
export function createInboxChanges({ outbox, account, fresh, load, notify, rename, show, back }: Ports) {
  const views = new WeakMap<AppData, { entries: ReturnType<Outbox['snapshot']>; view: AppData }>();
  async function read() {
    const data = await load();
    show(data);
    return data;
  }

  const courier: Courier<Change, unknown, Why> = {
    async deliver({ id, email, from, next }) {
      const find = (data: AppData) => data.mailboxes.find(box => box.id === id && box.email === email);
      /** Undefined: the inbox still has what was there before. */
      function look(data: AppData): Answer<unknown, Why> | undefined {
        const box = find(data);
        if (!box) return { refused: 'gone' };
        if (has(box, next)) return { done: undefined };
        if (!data.canWrite || !has(box, from)) return { refused: 'other' };
      }
      const now = fresh() ?? await read();
      const known = look(now);
      if (known) return known;
      const box = find(now)!;
      let refused = false;
      try {
        if (next.name === undefined) {
          const data = await notify(id, written(box, next).notifications);
          show(data);
          return look(data) ?? 'failed';
        }
        await rename(id, next.name, box.displayName ?? '');
      } catch (error) { refused = hasStatus(error) && error.status < 500 && error.status !== 429; }
      // The account says what became of it. Perhaps only the answer was lost.
      return look(await read()) ?? (refused ? { refused: 'other' } : 'failed');
    },
    merge: (first, second) => ({ ...second, from: { ...second.from, ...first.from }, next: { ...first.next, ...second.next } }),
    after: change => change,
    back({ id, email, next }, why) { if (why !== 'gone') back({ id, email }, next); },
  };

  /** The same answer of the server, with every change in it that was made here. */
  function view(data: AppData): AppData {
    const entries = outbox.snapshot();
    const last = views.get(data);
    if (last?.entries === entries) return last.view;
    const changes = entries.flatMap(entry => entry.kind === kind ? [entry.value as Change] : []);
    const view = !changes.length ? data : { ...data, mailboxes: data.mailboxes.map(box =>
      changes.reduce((now, { id, next }) => id === box.id ? written(now, next) : now, box)) };
    views.set(data, { entries, view });
    return view;
  }

  return {
    view,
    /** Brings what waits to the server, until the returned call. */
    start: () => outbox.courier(kind, courier),
    /** The same change for one inbox or for several. False: it can’t be made. */
    save(ids: readonly string[], change: InboxChange): boolean {
      const data = account();
      const boxes = data ? view(data).mailboxes.filter(box => ids.includes(box.id)) : [];
      const next: Fields = 'name' in change ? { name: oneLine(change.name) } : change.notifications;
      // These are personal alerts. canEdit controls the shared sending rule.
      if (!data?.canWrite || !ids.length || boxes.length !== ids.length || !boxes.every(box => validSelection(written(box, next).notifications))) return false;
      for (const box of boxes) {
        if (has(box, next)) continue;
        const now = fieldsOf(box);
        const from: Fields = Object.fromEntries(Object.keys(next).map(key => [key, now[key]]));
        outbox.put(kind, box.id + ('name' in next ? '/name' : ''), { id: box.id, email: box.email, from, next } satisfies Change);
      }
      return true;
    },
  };
}
