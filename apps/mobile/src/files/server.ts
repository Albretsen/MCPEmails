import { toByteArray } from 'base64-js';
import { previewMatches, type AttachmentInfo } from '../approval/attachmentProtocol.ts';
import type { ActivityEntry, AttentionItem } from '../settings/contract.ts';
import { type FileItem, listed, type Load } from './loader.ts';

export type OnBytes = (piece: Uint8Array, total: number | null) => void;
export type Ask = (path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal; onBytes: OnBytes }) => Promise<unknown>;

/** The email changed, was sent or is gone since it was shown. Asking for its file again doesn't help. */
const over = ['changed', 'draft_changed', 'gone', 'draft_gone', 'held', 'sent'];

/** Asks the server for one file. It comes as it is, or the answer says why not.
 * `exact`: for a file the server keeps itself, whose size it knows to the byte. */
export function fromServer(ask: Ask, path: string, body: object, exact?: AttachmentInfo): Load {
  return async (write, signal) => {
    let received = 0;
    const answer = await ask(path, { method: 'POST', body, signal, onBytes: (piece, total) => {
      received += piece.length;
      write(piece, total);
    } });
    if (answer === undefined) return exact && received !== exact.size ? 'failed' : undefined;
    // A server from before files came as they are.
    if (exact && previewMatches(exact, answer)) {
      write(toByteArray(answer.base64), null);
      return;
    }
    const status = (answer as { status?: unknown } | null)?.status;
    return status === 'too_large' ? status : over.includes(String(status)) ? 'changed' : 'failed';
  };
}

/** The files of one email, which the server finds by their place in it and their name. `email` names exactly this
 * version of it, as `path` wants it. `open`: false for a file that is no longer kept, which is only listed. */
export function filesOf(ask: Ask, path: '/drafts' | '/original' | '/settings/attachment', email: object,
  files: readonly { name: string; bytes: number | null; open?: boolean }[]): FileItem[] {
  return files.map(({ name, bytes, open = true }, position) => {
    const file = { position, name };
    return { key: JSON.stringify([path, email, file]), name, bytes,
      load: open ? fromServer(ask, path, { ...email, ...(path === '/original' ? { file } : file) }) : undefined };
  });
}

/** The files of an email in Activity. The server says which of them it still has. */
export const activityFiles = (ask: Ask, { id, mailboxId, createdAt, kind, files, attachmentNames = [] }: ActivityEntry) => files
  ? filesOf(ask, '/settings/attachment', { id, mailboxId, createdAt, kind }, files.map(file => ({ ...file, open: !!file.open })))
  : listed(attachmentNames.map(name => ({ name })));

/** Which of `notes` names the files, where they have rows of their own. -1: none. The server says it after everything
 * about addresses, so it is the last one that fits: a file can be called like the address that replies go to. */
export function fileNote({ draft, files, notes = [] }: AttentionItem) {
  const names = draft?.attachments?.length ? undefined : files?.map(file => file.name).join(', ');
  return names ? notes.findLastIndex(note => note.endsWith(': ' + names)) : -1;
}
/** Text of a request without the line that names its files, where they have rows of their own. Builds 11 and 14 have
 * no rows for files that are only listed beside the draft, so the server also names those above the text. */
export function withoutNames(item: AttentionItem, text: string) {
  const line = item.notes?.[fileNote(item)];
  if (!line) return text;
  const [above, ...rest] = text.split('\n\n');
  return [above.split('\n').filter(note => note !== line).join('\n'), ...rest].filter((part, i) => part || i).join('\n\n');
}
/** A request as the app shows it. Approving one asks for a text, so an email that is only files keeps the line. */
export function namedOnce(item: AttentionItem): AttentionItem {
  const body = item.draft && withoutNames(item, item.draft.body);
  return body ? { ...item, draft: { ...item.draft!, body } } : item;
}
