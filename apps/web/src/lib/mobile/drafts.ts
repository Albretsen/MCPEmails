// The app's Drafts tab: emails the assistant saved that nobody has sent.
//
// The mail itself is client-api's work (supabase/functions/client-api/
// mobile-drafts.ts). It checks membership, role and mailbox visibility again
// for every call and decides everything about sending. This side verifies the
// person, takes the workspace from the shared context, and turns a message into
// the text the recipient will read. See docs/mobile/drafts.md.
import { neutralizeText } from '@/lib/textSafety';
import { mailEdgeFetch } from '@/lib/deploy/mail-edge';
import { MobileError, type MobileContext } from './auth';
import { fileAnswer } from './files';
import { reviewLabels } from './review-notes';
import { reviewText } from './review-text';
import { formattedReview, hasFormatting } from './formatted';

type Row = Record<string, unknown>;
type Op = keyof typeof operations;

// Which fields each operation takes, and how long a person may wait for it.
// A send gets longest: giving up early would leave it uncertain for no reason.
const operations = {
  list: { needs: [], may: ['cursor', 'q'], ms: 55_000, perMinute: 60 },
  read: { needs: ['mailboxId', 'id'], may: [], ms: 35_000, perMinute: 120 },
  // One file of the version on screen. The time covers all of the download on a slow phone.
  file: { needs: ['mailboxId', 'id', 'version', 'position', 'name'], may: [], ms: 280_000, perMinute: 60 },
  // The drafts on the first page, read ahead of a tap.
  open: { needs: ['items'], may: [], ms: 40_000, perMinute: 60 },
  // How the version on screen looks. Nothing is kept here, so the mailbox is read again.
  look: { needs: ['mailboxId', 'id', 'version'], may: [], ms: 35_000, perMinute: 120 },
  save: { needs: ['mailboxId', 'id', 'version', 'to', 'cc', 'bcc', 'subject'], may: ['body'], ms: 80_000, perMinute: 30 },
  send: { needs: ['mailboxId', 'id', 'version'], may: ['sendAnyway', 'again'], ms: 75_000, perMinute: 30 },
  discard: { needs: ['items'], may: [], ms: 90_000, perMinute: 30 },
} as const;
const names: Record<string, string> = { mailboxId: 'inbox_id', id: 'draft_id', sendAnyway: 'send_anyway' };

const record = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const rename = (row: Row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null)
  .map(([key, value]) => [names[key] ?? key, value]));

function parse(body: unknown): { op: Op; workspaceId: unknown; args: Row } {
  if (!record(body) || typeof body.op !== 'string' || !Object.hasOwn(operations, body.op)) throw new MobileError(400);
  const { op, workspaceId, ...rest } = body;
  const { needs, may } = operations[op as Op];
  const known: readonly string[] = [...needs, ...may];
  if (needs.some(key => rest[key] === undefined) || Object.keys(rest).some(key => !known.includes(key))) throw new MobileError(400);
  const args = rename(rest);
  if (op === 'discard' || op === 'open') {
    if (!Array.isArray(rest.items) || !rest.items.every(record)) throw new MobileError(400);
    args.items = rest.items.map(({ mailboxId, id, version, writtenAt }) =>
      ({ inbox_id: mailboxId, draft_id: id, ...(op === 'discard' ? { version, written_at: writtenAt } : {}) }));
  }
  return { op: op as Op, workspaceId, args };
}

/** Null: no answer. For a send that means nobody knows whether it went out. */
async function ask(ctx: MobileContext, op: Op, args: Row): Promise<Row | Response | null> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new MobileError(503);
  let status = 0;
  try {
    const response = await mailEdgeFetch(base + '/functions/v1/client-api/mobile-drafts', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, redirect: 'error',
      body: JSON.stringify({ op, user_id: ctx.userId, workspace_id: ctx.workspaceId, args }),
      signal: AbortSignal.timeout(operations[op].ms),
    });
    status = response.status;
    if (op === 'file' && response.ok && response.headers.get('content-type') === 'application/octet-stream') return response;
    const answer: unknown = await response.json();
    if (response.ok && record(answer)) return answer;
  } catch {
    // No detail in the log: the request carries a service key and somebody's mail.
  }
  console.error('[api/mobile/drafts] ' + op + ' got no answer', status);
  // Refused before anything was asked of the mailbox.
  if (status === 429 || status === 400) throw new MobileError(status);
  // Not a member any more. A 403 would sign the phone out of the whole account.
  if (status === 403) throw new MobileError(409);
  if (status === 404) throw new MobileError(503);
  return null;
}

const strings = (value: unknown) => Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];

function draftView(ctx: MobileContext, row: Row) {
  const text = typeof row.text === 'string' ? row.text : null;
  // The words the recipient gets. A message that text cannot show is not
  // offered for sending: nobody could have read what they would be sending.
  let shown: string | null = null;
  try {
    if (text !== null) shown = typeof row.html === 'string' ? reviewText(row.html, text, reviewLabels(ctx.language)) : neutralizeText(text);
  } catch { /* Stays null. */ }
  return {
    id: row.id, mailboxId: row.inbox_id, mailbox: row.mailbox, version: row.version, writtenAt: row.written_at,
    from: row.from, replyTo: strings(row.reply_to), to: strings(row.to), cc: strings(row.cc), bcc: strings(row.bcc),
    subject: row.subject, text: shown, attachments: row.attachments, edit: shown === null ? null : row.edit,
    canEdit: row.can_edit === true, canDiscard: row.can_discard === true,
    canSend: row.can_send === true && shown !== null, held: row.held === true,
    unconfirmed: row.unconfirmed === true, again: typeof row.again === 'string' ? row.again : null,
    earlier: row.earlier === true,
    ...(shown !== null && typeof row.html === 'string' && hasFormatting(row.html) && { formatted: true }),
  };
}

/** `formatted` is null when only the text of this version can be shown. Without it, that version is not there any more. */
function look(ctx: MobileContext, answer: Row, version: unknown) {
  const row = answer.draft;
  if (!record(row)) return answer;
  if (row.version !== version) return { status: 'changed' };
  const { text } = draftView(ctx, row);
  const { html, text: plain } = row;
  return { formatted: text !== null && typeof html === 'string' && typeof plain === 'string' ? formattedReview({ html, text: plain }, text, ctx.language) : null };
}

export async function drafts(ctx: MobileContext, body: unknown, limited: (key: string, limit: number) => Promise<boolean>) {
  const { op, workspaceId, args } = parse(body);
  if (workspaceId !== ctx.workspaceId) throw new MobileError(409);
  if (await limited('mobile-drafts:' + op + ':' + ctx.userId, operations[op].perMinute)) throw new MobileError(429);
  const { version, ...which } = args;
  const answer = await (op === 'look' ? ask(ctx, 'read', which) : ask(ctx, op, args));
  if (!answer) {
    if (op === 'send') return { status: 'uncertain' };
    throw new MobileError(503);
  }
  if (answer instanceof Response) return fileAnswer(answer);
  if (op === 'list') {
    if (!Array.isArray(answer.drafts) || !Array.isArray(answer.failed)) throw new MobileError(503);
    return {
      drafts: answer.drafts.map((row: Row) => ({ id: row.id, mailboxId: row.inbox_id, mailbox: row.mailbox, writtenAt: row.written_at,
        subject: row.subject, to: row.to, preview: row.preview,
        unconfirmed: typeof row.unconfirmed === 'boolean' ? row.unconfirmed : null })),
      failed: answer.failed.map((row: Row) => ({ mailboxId: row.inbox_id, mailbox: row.mailbox, reason: row.reason })),
      cursor: answer.cursor ?? null,
    };
  }
  if (op === 'look') return look(ctx, answer, version);
  // One that is not in the answer is read when it is opened.
  if (op === 'open') return { drafts: (Array.isArray(answer.drafts) ? answer.drafts : []).filter(record).map(row => draftView(ctx, row)) };
  if (op === 'discard') {
    return { results: (Array.isArray(answer.results) ? answer.results : []).map((row: Row) =>
      ({ mailboxId: row.inbox_id, id: row.draft_id, status: row.status, ...(row.reason ? { reason: row.reason } : {}) })) };
  }
  return { ...answer, ...(op === 'send' || op === 'file' ? {} : { draft: record(answer.draft) ? draftView(ctx, answer.draft) : null }) };
}
