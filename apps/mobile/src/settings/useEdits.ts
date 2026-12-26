import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { Access } from '../auth/Account';
import { WorkspaceUnavailable } from '../auth/accountTransport';
import { bringFile, dropFile, foundFile } from '../files/folder';
import { outboxOf } from '../storage/outbox.ts';
import type { Shelf } from '../storage/store.ts';
import { undo } from '../ui/undo.ts';
import { sameRequest } from './approval';
import { createSettingsClient } from './client';
import type { AppData, ApprovalChange, AttentionItem } from './contract';
import { type Copies, createEdits, tellReturned } from './edits.ts';
import { finish } from './extraTime';
import type { useSettings } from './useSettings';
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
 * The account with every edit of a request in it that was saved here, whether the server has it yet or not. What the
 * phone keeps and what a notification is compared with stay as the server said it: that is `untouched`.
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
  const edits = useMemo(() => {
    if (!shelf || !userId || !workspaceId) return;
    // For as long as it takes, also when the app is left right after somebody saved.
    const client = createSettingsClient(lasting(request, { userId, workspaceId }));
    const mine = (data: AppData) => {
      if (data.user.id !== userId || data.workspaceId !== workspaceId) throw new WorkspaceUnavailable(workspaceId);
      return data;
    };
    return createEdits({
      shelf, outbox: outboxOf(shelf), copies, name: randomUUID,
      data: () => now.current.server.account(), refresh: () => now.current.server.reload(),
      load: async () => mine(await within(12_000, client.load)),
      change: async change => mine(await within(35_000, signal => client.changeApproval(change, signal))),
    });
  }, [request, shelf, userId, workspaceId]);
  useSyncExternalStore(edits?.subscribe ?? none, () => edits?.version());

  useEffect(() => edits?.start(), [edits]);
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
    if (!edits || !shelf || !untouched || stale || revalidating) return;
    void edits.tidy(untouched);
    void outboxOf(shelf).poke();
  }, [edits, shelf, untouched, stale, revalidating]);
  useEffect(() => {
    if (!shelf) return;
    const box = outboxOf(shelf);
    const listener = AppState.addEventListener('change', state => { if (state === 'background' && box.snapshot().length) finish(box.poke()); });
    return () => listener.remove();
  }, [shelf]);

  return {
    ...server, edits, data: data && edits ? edits.view(data) : data,
    latest() {
      const latest = server.latest();
      return latest && edits ? edits.view(latest) : latest;
    },
    /** False: it can’t be changed any more. */
    edit: (change: ApprovalChange) => !!edits?.save(change),
  };
}
