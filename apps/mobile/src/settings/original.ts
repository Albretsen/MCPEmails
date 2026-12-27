import { type FileItem, listed } from '../files/loader.ts';
import { filesOf } from '../files/server.ts';
import { fileSize } from '../files/size.ts';
import { t } from '../i18n/index.ts';
import type { ApprovalKey } from './allow.ts';
import { scoped, type Request, type Scope, type ScopedReply } from './scoped.ts';

// The email a forward would send. Its sender wrote all of it. The server reads
// it from the mailbox for each request, and the app keeps it only on screen.
type Attached = { filename: string; size_bytes: number | null };
type Named = { name: string; bytes: number | null };
export type Original =
  | { status: 'ok'; moved: boolean; from_name: string | null; from_email: string | null; date: string | null; preview: string; attachments: FileItem[] }
  | { status: 'unavailable'; reason: string };

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => v === null || typeof v === 'string';
export const unread: Original = { status: 'unavailable', reason: 'mailbox' };

/** `files`: how to get them. Without it they are only listed. */
export function readOriginal(value: unknown, files: (attached: Named[]) => FileItem[] = listed): Original {
  if (!record(value)) return unread;
  if (value.status === 'unavailable' && typeof value.reason === 'string') return value as Original;
  return value.status === 'ok' && typeof value.moved === 'boolean' && text(value.from_name) && text(value.from_email) &&
    text(value.date) && typeof value.preview === 'string' && Array.isArray(value.attachments) &&
    value.attachments.every(f => record(f) && typeof f.filename === 'string' && (f.size_bytes === null || typeof f.size_bytes === 'number'))
    ? { ...value, attachments: files((value.attachments as Attached[]).map(f => ({ name: f.filename, bytes: f.size_bytes }))) } as Original : unread;
}

export async function loadOriginal(request: Request, scope: Scope, { id, mailboxId, createdAt, revision }: ApprovalKey, signal: AbortSignal) {
  const key = { id, mailboxId, createdAt, revision };
  // The server gives the mailbox 20 seconds.
  const reply = await scoped<ScopedReply & { original?: unknown }>(request, scope, '/original', key, signal, 25000);
  return readOriginal(reply.original, files => filesOf(request, '/original', { ...key, workspaceId: scope.workspaceId }, files));
}

/** Whether the short view leaves something out. A guess on the safe side: an extra arrow does no harm. */
export function longOriginal({ preview, attachments }: Extract<Original, { status: 'ok' }>, fontScale = 1) {
  const text = preview.trim();
  // Several files have a row each, where they can be opened.
  return text.split('\n').length > 3 || text.length * fontScale * fontScale > 90 || attachments.length > 1 ||
    attachments.some(file => (file.name.length + 12) * fontScale > 34);
}

/** One line for the files: the name of a single one. Several names cut to one line would read like one file. */
export function filesLine(files: readonly Named[]) {
  const all = files.reduce<number | null>((sum, { bytes }) => sum === null || bytes === null ? null : sum + bytes, 0);
  return files.length ? [files.length > 1 ? t('{count} files', { count: files.length }) : files[0].name, fileSize(all)].filter(Boolean).join(' · ') : '';
}

export function whyUnread(reason: string) {
  switch (reason) {
    case 'not_found': return t('This message is no longer in the inbox, so it can’t be forwarded. You can still reject this request.');
    case 'ambiguous': return t('Two messages in the inbox look like the same one, so it isn’t clear which to forward. Approving sends nothing. You can still reject this request.');
    case 'unreadable': return t('Couldn’t open this request, so the message can’t be shown. You can still reject this request.');
    default: return t('Couldn’t open the message just now. Try again later. You can still reject this request.');
  }
}
