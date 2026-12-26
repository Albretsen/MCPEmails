import type { ApprovalKey } from '../settings/allow.ts';
import { scoped, type Request, type Scope, type ScopedReply } from '../settings/scoped.ts';
import type { Link } from './links.ts';

/**
 * How an email looks to who gets it. The server writes it anew from the version
 * on screen (lib/mobile/formatted.ts there) and the app keeps it only on screen.
 */
export type Formatted = {
  /** Links go to "link:0" and so on, never to an address. */
  html: string;
  links: Link[];
  /** It has colors or pictures of its own, made for a white page. */
  colors: boolean;
  /** Pictures that are left out: on the internet, or kept with the mailbox. */
  remote: number;
  missing: number;
  /** Shown as text around it: notes about what is sent, and a text version that says something else. */
  before: string;
  after: string;
};
/** Null when only the text can be shown. */
export type LoadFormatted = (signal: AbortSignal) => Promise<Formatted | null>;

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function readFormatted(value: unknown): Formatted | null {
  if (value === null) return null;
  if (record(value) && typeof value.html === 'string' && value.html.trim() && value.html.length <= 1_000_000 &&
      Array.isArray(value.links) && value.links.every(link => record(link) && typeof link.text === 'string' && typeof link.href === 'string') &&
      typeof value.colors === 'boolean' && count(value.remote) && count(value.missing) &&
      typeof value.before === 'string' && typeof value.after === 'string') return value as Formatted;
  throw Error('Unknown answer');
}

export async function loadFormatted(request: Request, scope: Scope, { id, mailboxId, createdAt, revision }: ApprovalKey, signal: AbortSignal) {
  const reply = await scoped<ScopedReply & { formatted?: unknown }>(request, scope, '/formatted', { id, mailboxId, createdAt, revision }, signal);
  return readFormatted(reply.formatted);
}
