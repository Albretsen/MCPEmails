import { isRecord } from '../settings/contract.ts';

export type Ref = { mailboxId: string; id: string };
export type Listed = Ref & { mailbox: string; writtenAt: string; subject: string; to: string[]; preview: string;
  /** A send of this draft, in any version, may have gone out. Null: the server couldn’t tell, which is never the same as no. */
  unconfirmed: boolean | null };
export type Failed = { mailboxId: string; mailbox: string; reason: 'reconnect' | 'unavailable' };
export type Listing = { drafts: Listed[]; failed: Failed[]; cursor: string | null };
/** One draft as the mailbox holds it. `version` names exactly what is on screen: a send or a save of anything else is refused. */
export type Opened = Ref & {
  mailbox: string; version: string; writtenAt: string | null; from: string; replyTo: string[]; to: string[]; cc: string[]; bcc: string[]; subject: string;
  /** What the recipient reads. Null: it can't be shown as text, so it can't be sent from here. */
  text: string | null;
  attachments: { name: string; size: number }[];
  /** Null: nothing can be changed here. A null `body`: the text has formatting that an edit would lose. */
  edit: { body: string | null; signature: string | null; quote: string | null } | null;
  canEdit: boolean; canDiscard: boolean; canSend: boolean;
  /** This person's Send asks someone else for approval. */
  held: boolean;
  /** A send of this version may already have gone out. */
  unconfirmed: boolean;
  /** Given back with a send that a person confirmed after an unconfirmed one. Null while that one may still be running. */
  again: string | null;
  /** A send from before the draft was changed may have gone out. It's a warning, nothing is blocked. */
  earlier: boolean;
  /** The text has formatting, and the store can ask how it looks. */
  formatted?: boolean;
};
export type Missing = 'gone' | 'sent' | 'held';
export type Reading = { status: 'ok'; draft: Opened } | { status: Missing } | { status: 'failed'; reason: Failed['reason'] };
export type Saving = { status: 'saved'; draft: Opened | null } | { status: Missing | 'changed' | 'unsupported' | 'recipients' | 'refused' }
  | { status: 'failed'; reason: Failed['reason'] };
export type Refusal = 'role' | 'mailbox' | 'receive_only' | 'reconnect' | 'recipients' | 'frozen' | 'paused' | 'limit' | 'domain' | 'provider' | 'unavailable';
/**
 * Why, more exactly than `reason`, which is all the first build with Drafts knows. The last four
 * are the phone's own. `address` is the one it is about, `said` the provider's words.
 */
export type Cause = 'recipient_refused' | 'recipient_not_allowed' | 'sender_refused' | 'too_large' | 'content_refused' | 'account_blocked'
  | 'mailbox_full' | 'connection_refused' | 'provider_refused' | 'server_unreachable' | 'server_busy' | 'our_side' | 'offline' | 'too_fast' | 'access' | 'unseen';
export type Next = 'recipients' | 'edit' | 'later' | 'reconnect' | 'admin' | 'provider' | 'support';
export type Detail = { code?: Cause; next?: Next; address?: string; said?: string };
export type Sending = { status: 'sent' | 'held' | 'gone' | 'changed' | 'uncertain' } | { status: 'refused'; reason: Refusal; detail?: Detail }
  | { status: 'collision'; by: string | null; at: string | null };
export type Discarded = Ref & { status: 'discarded' | 'changed' | Missing | 'refused' | 'failed'; reason?: string };

class Unreadable extends Error {}
function need(ok: unknown): asserts ok { if (!ok) throw new Unreadable('Unreadable drafts'); }
const word = (value: unknown) => { need(typeof value === 'string' && value); return value as string; };
const text = (value: unknown) => { need(typeof value === 'string'); return value as string; };
const maybe = (value: unknown) => typeof value === 'string' && value ? value : null;
const texts = (value: unknown) => { need(Array.isArray(value)); return (value as unknown[]).map(text); };
const date = (value: unknown) => { need(typeof value === 'string' && Number.isFinite(Date.parse(value))); return value as string; };
// A reason added later still means that it didn't work.
const problem = (value: unknown): Failed['reason'] => value === 'reconnect' ? 'reconnect' : 'unavailable';
const missing = (value: unknown): value is Missing => value === 'gone' || value === 'sent' || value === 'held';

export function parseReply(value: unknown, workspaceId: string) {
  need(isRecord(value) && value.workspaceId === workspaceId);
  return value;
}

export function parseListing(value: Record<string, unknown>): Listing {
  need(Array.isArray(value.drafts) && Array.isArray(value.failed));
  return {
    drafts: value.drafts.map(row => {
      need(isRecord(row));
      return { id: word(row.id), mailboxId: word(row.mailboxId), mailbox: word(row.mailbox), writtenAt: date(row.writtenAt),
        subject: text(row.subject), to: texts(row.to), preview: text(row.preview),
        unconfirmed: typeof row.unconfirmed === 'boolean' ? row.unconfirmed : null };
    }),
    failed: value.failed.map(row => {
      need(isRecord(row));
      return { mailboxId: word(row.mailboxId), mailbox: word(row.mailbox), reason: problem(row.reason) };
    }),
    cursor: maybe(value.cursor),
  };
}

export function parseOpened(value: unknown): Opened {
  need(isRecord(value) && Array.isArray(value.attachments));
  const { edit } = value;
  return {
    id: word(value.id), mailboxId: word(value.mailboxId), mailbox: word(value.mailbox), version: word(value.version),
    writtenAt: value.writtenAt ? date(value.writtenAt) : null, from: word(value.from), replyTo: texts(value.replyTo),
    to: texts(value.to), cc: texts(value.cc), bcc: texts(value.bcc), subject: text(value.subject),
    text: typeof value.text === 'string' ? value.text : null,
    attachments: value.attachments.map(row => { need(isRecord(row)); return { name: text(row.name), size: Number(row.size) || 0 }; }),
    edit: isRecord(edit) ? { body: typeof edit.body === 'string' ? edit.body : null, signature: maybe(edit.signature), quote: maybe(edit.quote) } : null,
    canEdit: value.canEdit === true, canDiscard: value.canDiscard === true, canSend: value.canSend === true && typeof value.text === 'string',
    held: value.held === true, unconfirmed: value.unconfirmed === true, again: maybe(value.again), earlier: value.earlier === true,
    ...(value.formatted === true && { formatted: true }),
  };
}

/** Drafts read ahead of a tap. One that can't be read is left out: opening it asks for it. */
export function parseAhead(value: Record<string, unknown>): Opened[] {
  need(Array.isArray(value.drafts));
  return value.drafts.flatMap(row => { try { return [parseOpened(row)]; } catch { return []; } });
}

export function parseReading(value: Record<string, unknown>): Reading {
  if (value.status === 'ok') return { status: 'ok', draft: parseOpened(value.draft) };
  if (missing(value.status)) return { status: value.status };
  need(value.status === 'failed');
  return { status: 'failed', reason: problem(value.reason) };
}

export function parseSaving(value: Record<string, unknown>): Saving {
  const { status } = value;
  if (status === 'saved') return { status, draft: value.draft ? parseOpened(value.draft) : null };
  if (missing(status) || status === 'changed' || status === 'unsupported' || status === 'recipients' || status === 'refused') return { status };
  need(status === 'failed');
  return { status: 'failed', reason: problem(value.reason) };
}

const refusals = ['role', 'mailbox', 'receive_only', 'reconnect', 'recipients', 'frozen', 'paused', 'limit', 'domain', 'provider', 'unavailable'];
const causes = ['recipient_refused', 'recipient_not_allowed', 'sender_refused', 'too_large', 'content_refused', 'account_blocked', 'mailbox_full',
  'connection_refused', 'provider_refused', 'server_unreachable', 'server_busy', 'our_side'];
const nexts = ['recipients', 'edit', 'later', 'reconnect', 'admin', 'provider', 'support'];
/** What isn't understood is left out, and `reason` explains the refusal then. */
function parseDetail(value: unknown): { detail?: Detail } {
  if (!isRecord(value)) return {};
  const short = (text: unknown) => typeof text === 'string' && text.length <= 320 ? maybe(text) : null;
  const address = short(value.address), said = short(value.said);
  const known = causes.includes(value.code as string);
  return { detail: { ...(known ? { code: value.code as Cause } : {}), ...(nexts.includes(value.next as string) ? { next: value.next as Next } : {}),
    ...(known && address ? { address } : {}), ...(known && said ? { said } : {}) } };
}
/** Anything not understood is uncertain. It must never read as "not sent". */
export function parseSending(value: Record<string, unknown>): Sending {
  const { status, reason } = value;
  if (status === 'refused') return refusals.includes(reason as string) ? { status, reason: reason as Refusal, ...parseDetail(value.detail) } : { status: 'uncertain' };
  if (status === 'collision') return { status, by: maybe(value.by), at: maybe(value.at) };
  return { status: status === 'sent' || status === 'held' || status === 'gone' || status === 'changed' ? status : 'uncertain' };
}

export function parseDiscarded(value: Record<string, unknown>): Discarded[] {
  need(Array.isArray(value.results));
  return value.results.map(row => {
    need(isRecord(row));
    const { status } = row;
    return { id: word(row.id), mailboxId: word(row.mailboxId), ...(maybe(row.reason) ? { reason: row.reason as string } : {}),
      status: status === 'discarded' || status === 'changed' || missing(status) || status === 'refused' ? status : 'failed' };
  });
}
