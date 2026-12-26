import { createCipheriv, randomBytes } from 'node:crypto';
import { decryptToken } from '@/lib/crypto';
import { clip } from './clip';
import type { Review } from './providers';

// What `verify` releases under a live lease: the sealed push token and, for a
// phone that shows the subject, its sealed key. The token alone for a mailbox whose
// message details this person keeps private, and from a database without
// 20261226170000.
export type Released = string | { token: string; previewKey: string };
export function released(answer: Released): { token: string; previewKey?: string } {
  return typeof answer === 'string' ? { token: answer } : answer;
}

type Draft = { subject: string; to: string[]; cc: string[]; bcc: string[]; sendAt: string | null };

/**
 * What a notification may say about the email, sealed with a key that only this
 * phone has: Apple and Google carry bytes. The format is in
 * docs/mobile/notifications.md. It is bound to the exact version, so it cannot be
 * shown for another request. Undefined when anything is wrong: the alert goes out
 * without it, and nothing about it is logged.
 */
export function sealPreview(sealedKey: string | undefined, { workspaceId, id, revision }: Review, draft?: Draft, assistant?: string) {
  if (!sealedKey || !draft) return;
  try {
    const { subject, to, cc, bcc, sendAt } = draft;
    // Always one line, and one that an iPhone can read: a subject can still hold two
    // kinds of break here, and half an emoji. Bounded, so that a payload stays far
    // below the 4096 bytes that Apple takes.
    const line = subject.toWellFormed().replace(/[\u2028\u2029]/g, ' ');
    const text = JSON.stringify({ s: clip(line, 180), t: clip(to[0], 120), n: to.length + cc.length + bcc.length - 1,
      a: assistant, at: sendAt ?? undefined });
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(decryptToken(sealedKey), 'base64url'), nonce);
    cipher.setAAD(Buffer.from([workspaceId, id, revision].join('.')));
    return Buffer.concat([nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
  } catch { /* Shown without it. */ }
}
