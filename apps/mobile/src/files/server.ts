import { toByteArray } from 'base64-js';
import { previewMatches, type AttachmentInfo } from '../approval/attachmentProtocol.ts';
import type { Load } from './loader.ts';

type Ask = (path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal; onBytes: (piece: Uint8Array, total: number | null) => void }) => Promise<unknown>;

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
