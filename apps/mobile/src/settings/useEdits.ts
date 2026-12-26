import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { Access } from '../auth/Account';
import { WorkspaceUnavailable } from '../auth/accountTransport';
import { bringFile, dropFile, foundFile } from '../files/folder';
import { t } from '../i18n/index.ts';
import { outboxOf } from '../storage/outbox.ts';
import { keepAnswer } from '../storage/start.ts';
import type { Shelf } from '../storage/store.ts';
import { undo } from '../ui/undo.ts';
import { sameRequest } from './approval';
import { createSettingsClient, editTime } from './client';
import type { AppData, ApprovalChange, AttentionItem } from './contract';
import { type Copies, createEdits, tellReturned } from './edits.ts';
import { finish } from './extraTime';
import { createInboxChanges, senderKey } from './inboxChanges.ts';
import { inboxClient } from './inboxClient.ts';
import type { Selection } from './presentation';
import { notSaved, type useSettings } from './useSettings';
import { lasting } from './workspace';

const copies: Copies = {
  has: uri => !!foundFile(uri),
  read: uri => new File(foundFile(uri) ?? uri).bytes(),
  write: bringFile,
  drop: uri => dropFile(foundFile(uri) ?? uri),
};

/** Also for a transport that ignores the signal. */
async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const late = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('No answer'))));
  try { return await Promise.race([run(controller.signal), late]); } finally { clearTimeout(timer); }
}

const none = () => () => {};

/**
 * The account with everything in it that was saved here, whether the server has it yet or not: edits of requests, and
 * what was changed about an inbox. What the phone keeps and what a notification is compared with stay as the server
 * said it: that is `untouched`.
 */
export function useEdits(server: ReturnType<typeof useSettings>, { request, shelf, shows, open }: {
  request: Access['request']; shelf?: Shelf;
  /** Whether the page of this request is on screen. */
  shows: (item: AttentionItem) => boolean;
  open: (item: AttentionItem) => void;
}) {
  const now = useRef({ server, shows, open });
  useLayoutEffect(() => { now.current = { server, shows, open }; });
  const { data, untouched, stale, revalidating } = server;
  const userId = data?.user.id, workspaceId = data?.workspaceId;
  const outbox = shelf && outboxOf(shelf);
  const { edits, inboxes } = useMemo(() => {
    if (!shelf || !outbox || !userId || !workspaceId) return {};
    // For as long as it takes, also when the app is left right after somebody saved.
    const scope = { userId, workspaceId };
    const late = lasting(request, scope);
    const client = createSettingsClient(late);
    async function whole(ms: number, ask: (signal: AbortSignal) => Promise<AppData>) {
      const data = await within(ms, ask);
      if (data.user.id !== userId || data.workspaceId !== workspaceId) throw new WorkspaceUnavailable(workspaceId!);
      keepAnswer(shelf!, data);
      return data;
    }
    const account = () => now.current.server.account();
    const load = () => whole(12_000, client.load);
    return {
      edits: createEdits({
        shelf, outbox, copies, name: randomUUID, data: account, refresh: () => now.current.server.reload(), load,
        change: change => whole(editTime(change), signal => client.changeApproval(change, signal)),
      }),
      inboxes: createInboxChanges({
        outbox, account, fresh: () => now.current.server.fresh(), load, show: data => now.current.server.accept(data),
        notify: (id, next) => whole(35_000, signal => client.setNotifications(id, next, signal)),
        rename: (id, name, previous) => inboxClient(late, scope, id).rename(name, previous),
        back(box, { name }) {
          if (name === undefined) return notSaved();
          const place = 'typed/' + senderKey(box);
          // Somebody can be typing another one by now.
          if (shelf.get(place) === undefined) shelf.set(place, name);
          undo.tell({ title: box.email, message: t('Couldn’t save the name. Check your connection and try again.'), failed: true });
        },
      }),
    };
  }, [request, shelf, outbox, userId, workspaceId]);
  useSyncExternalStore(edits?.subscribe ?? none, () => edits?.version());
  useSyncExternalStore(outbox?.subscribe ?? none, () => outbox?.snapshot());

  useEffect(() => edits?.start(), [edits]);
  useEffect(() => inboxes?.start(), [inboxes]);
  useEffect(() => edits && tellReturned(edits, undo, {
    shows: item => now.current.shows(item), open: item => now.current.open(item),
    decided: item => {
      const { account, latest } = now.current.server;
      const waits = (data?: AppData) => !!data?.attention.some(row => sameRequest(row, item));
      return waits(account()) && !waits(latest());
    },
  }), [edits]);
  // With every answer of the server there is a connection again.
  useEffect(() => {
    if (!edits || !outbox || !untouched || stale || revalidating) return;
    void edits.tidy(untouched);
    void outbox.poke();
  }, [edits, outbox, untouched, stale, revalidating]);
  useEffect(() => {
    if (!outbox) return;
    const listener = AppState.addEventListener('change', state => { if (state === 'background' && outbox.snapshot().length) finish(outbox.poke()); });
    return () => listener.remove();
  }, [outbox]);

  return {
    ...server, edits, data: data && edits ? inboxes.view(edits.view(data)) : data,
    latest() {
      const latest = server.latest();
      return latest && edits ? edits.view(latest) : latest;
    },
    /** False: it can’t be changed any more. */
    edit: (change: ApprovalChange) => !!edits?.save(change),
    async save(id: string | readonly string[], change: Selection) {
      const ids = typeof id === 'string' ? [id] : id;
      return 'policy' in change ? server.save(ids[0], change) : !!inboxes?.save(ids, change);
    },
  };
}
