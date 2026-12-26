import { approvalAccess } from '@/lib/approvals/access';
import { canDecide, decideApproval, forwardAllowance, isExpired, kickDispatch, type ForwardAllowance } from '@/lib/approvals/decide';
import { sendingBrakes, type SendingBrakes } from '@/lib/approvals/brakes';
import { hasSenderWarning } from '@/lib/approvals/no-approval';
import { forwardFiles, forwardPreview } from './forward-preview';
import { reviewLabels, reviewNotes } from './review-notes';
import { reviewText } from './review-text';
import { composeHeld, plainHtml, splitHeld, type HeldSplit } from './held-edit';
import { checkHeldDraft, editHeldDraft } from './held-draft';
import { hasFormatting } from './formatted';
import { draftSnapshotFrom, readPayload, readSummary } from '@/lib/approvals/payload';
import { encryptToken } from '@/lib/crypto';
import { neutralizeText } from '@/lib/textSafety';
import type { Database } from '@/types/database.types';
import type { Askers } from './assistants';
import { MobileError, type MobileContext } from './auth';
import { filesFor, metadata, type StoredFile } from './attachments';

type Approval = Database['public']['Tables']['send_approvals']['Row'];
type Box = Pick<Database['public']['Tables']['inboxes']['Row'], 'visibility' | 'owner_user_id' | 'status'>;
type Row = Approval & { inboxes: Box | null };
type Key = Pick<Row, 'id' | 'revision'> & { createdAt: string; mailboxId: string };
type Fields = {
  body: string; subject: string; to: string[]; cc: string[]; bcc: string[]; sendAt: string | null;
};
type AttentionItem = Key & {
  kind: 'approval'; canDecide: boolean; recipients: string[]; subject: string;
  /** When it stops waiting. After that it is in Activity as expired, whether or not a job has marked it yet. */
  expiresAt?: string;
  /** The automation or the assistant that asks. Looked up for a whole answer at once (assistants.ts). */
  assistant?: string;
  /** Why a person has to look at the sender. Beside the draft: build 11 refuses unknown keys inside it. */
  senderWarning?: string;
  /** The app can ask for the original email (/api/mobile/original). */
  forward?: true;
  /** A saved draft, read from the mailbox when it was held. The app has it checked when the review opens (/api/mobile/held). */
  saved?: true;
  /** Every file that would be sent with it, except those of a forwarded email. In the order of `draft.attachments`, where that has them. */
  files?: ItemFile[];
  /** Finished lines about what is sent that have no field of their own. For the batch sheet, which shows no message text. */
  notes?: string[];
  draft?: Fields & { editable: boolean; attachments: ReturnType<typeof metadata> };
  /**
   * How the app edits a message that has a part it must not touch, or that
   * `draft.editable` does not cover. Beside the draft and never inside it, so
   * builds 11 and 14 ignore it and keep offering only what they do correctly.
   * An edit made from this carries `keep: true`.
   */
  edit?: HeldEdit;
  /** Why this person cannot edit it, for the app to say. Only when they may decide it. */
  noEdit?: 'mailbox' | 'requester' | 'forward' | 'draft' | 'formatting';
  /** The app can ask how the email looks (/api/mobile/formatted). `draft.body` has the same words. */
  formatted?: true;
};
type ItemFile = { name: string; bytes: number | null };
type Fixed = 'subject' | 'to' | 'attachments';
/** `body` is the person's own words. The rest is shown, never sent back. */
type HeldEdit = { body: string; signature?: string; quote?: string; files?: string[]; fixed?: Fixed[] };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const safe = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 1000 &&
  !/[\r\n\t]/.test(s) && neutralizeText(s) === s;
const sealed = (value: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(value)) });

function addresses(list: unknown, fixture: boolean): string[] {
  if (!Array.isArray(list) || list.length > 50 || !list.every(s => {
    if (!safe(s) || s.length > 254 || s.includes('..')) return false;
    const [local, domain, extra] = s.split('@');
    return extra === undefined && !!domain && domain.includes('.') &&
      /^[a-z0-9.!#$%&'*+/=?^_{|}~-]{1,64}$/i.test(local) && !local.startsWith('.') && !local.endsWith('.') &&
      domain.split('.').every(d => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(d)) &&
      (!fixture || domain.toLowerCase() === 'fixture.invalid');
  })) throw new MobileError(400);
  return list;
}

function fields(value: Record<string, unknown>, fixture: boolean): Fields {
  const { body, subject, sendAt } = value;
  const to = addresses(value.to, fixture);
  const cc = addresses(value.cc, fixture);
  const bcc = addresses(value.bcc, fixture);
  if (!to.length || to.length + cc.length + bcc.length > 50 || !safe(subject) ||
      typeof body !== 'string' || !body.trim() || body.length > 20000 || body.includes('\0') ||
      !(sendAt === null || (typeof sendAt === 'string' && Number.isFinite(Date.parse(sendAt)))))
    throw new MobileError(400);
  return { body, subject, to, cc, bcc, sendAt };
}

function replyAddresses(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  return addresses((Array.isArray(value) ? value : [value])
    .map(v => typeof v === 'string' ? v.match(/<([^<>\s]+)>$/)?.[1] ?? v : v), false);
}

// A provider draft's files stay with the provider: names and sizes only, no download.
function draftFiles(value: unknown): ItemFile[] {
  if (!Array.isArray(value) || value.length > 50) throw new MobileError(400);
  return value.map(file => {
    const name = typeof file === 'string' ? file : record(file) ? file.filename ?? file.name : undefined;
    if (!safe(name)) throw new MobileError(400);
    return { name, bytes: record(file) && typeof file.size_bytes === 'number' ? file.size_bytes : null };
  });
}

/** `listed`: every build refuses an answer with a page, a program, more than ten files or more than 5 MB
 * in `draft`. Such files are named beside it instead, as those of a saved draft are, and an edit keeps them. */
function carried(input: unknown): { files: StoredFile[]; listed: ItemFile[] } {
  try { return { files: filesFor(input), listed: [] }; } catch {
    return { files: [], listed: draftFiles(Array.isArray(input) ? input.map(file => ({ filename: file?.filename,
      size_bytes: typeof file?.data === 'string' ? Buffer.byteLength(file.data, 'base64') : null })) : input) };
  }
}

// A held schedule is stored signed (signature-compose.ts#heldSchedulePayload):
// the HTML part is the plain body plus one signature block. The phone shows the
// text part, so this accepts that shape only when the block reads the same as
// the signature text shown. Anything else is shown from its HTML, without editing.
const SIGNATURE_TEXT = '\n\n-- \n';
const SIGNATURE_OPEN = '\n<div class="mcpemails-signature">';
function signedHtml(text: string, html: unknown) {
  const at = text.lastIndexOf(SIGNATURE_TEXT);
  if (at < 0 || typeof html !== 'string') return false;
  const prefix = plainHtml(text.slice(0, at)) + SIGNATURE_OPEN;
  if (!html.startsWith(prefix) || !html.endsWith('</div>')) return false;
  const parts = html.slice(prefix.length, -'</div>'.length).split(/<[^<>]*>/);
  // A literal bracket is stored escaped, so one left here is broken markup.
  if (parts.some(part => /[<>]/.test(part))) return false;
  const shown = parts.join('')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const squash = (value: string) => value.replace(/\s+/g, '');
  return squash(shown) === squash(text.slice(at + SIGNATURE_TEXT.length));
}

// A forward holds the original locator and optional note. A reply holds
// threading arguments. The queue resolves subjects and reply recipients
// before sealing its summary. Never rewrite these as composed email sends.
function projection(ctx: MobileContext, row: Row, source: Record<string, unknown>, summary: Record<string, unknown>, listed: ItemFile[] = []) {
  const editable = row.operation === 'email_send' || row.operation === 'schedule_create';
  let message = source;
  if (row.operation === 'draft_send') {
    const snapshot = draftSnapshotFrom(source);
    if (source.to || source.cc || source.bcc || source.attachments ||
        !snapshot || snapshot.v !== 1 || snapshot.body_truncated !== false ||
        typeof source.draft_digest !== 'string' || !/^[a-f0-9]{64}$/.test(source.draft_digest) ||
        !safe(source.draft_id) || !Array.isArray(snapshot.reply_to) || !Array.isArray(snapshot.attachments) ||
        !Array.isArray(snapshot.cc) || !Array.isArray(snapshot.bcc)) return null;
    message = { ...snapshot, body: snapshot.body_text, html_body: snapshot.body_html };
  } else if (row.operation === 'email_reply' || row.operation === 'email_forward') {
    const forward = row.operation === 'email_forward';
    const ids = source.message_ids;
    const single = typeof source.message_id === 'string' && !!source.message_id.trim() && ids === undefined;
    const batch = forward && source.message_id === undefined && Array.isArray(ids) && ids.length > 0 && ids.length <= 50 &&
      ids.every(id => typeof id === 'string' && !!id.trim());
    if ((!single && !batch) || !safe(summary.subject)) return null;
    if (batch && ids.length > 1 && !summary.subject.endsWith(` (and ${ids.length - 1} more)`)) return null;
    if (forward) {
      if ((source.include_attachments !== undefined && typeof source.include_attachments !== 'boolean') ||
          (source.body !== undefined && typeof source.body !== 'string')) return null;
      message = { ...source, subject: summary.subject };
    } else {
      // Derived recipients may be formatted as Name <address>. Only the
      // final mailbox from the server-generated label goes to the client.
      if (source.to !== undefined || !Array.isArray(summary.to)) return null;
      const to = summary.to.map(value => typeof value === 'string'
        ? value.match(/<([^<>\s]+)>$/)?.[1] ?? value : value);
      message = { ...source, subject: summary.subject, to };
    }
  } else if (!editable) return null;

  const text = message.body ?? '';
  if (typeof text !== 'string') return null;
  const composed = editable || row.operation === 'email_reply' || row.operation === 'draft_send';
  // The app has one text field. Put what it has no row for in front of the
  // message, and never offer an edit that would drop it or flatten the HTML.
  const labels = reviewLabels(ctx.language);
  const html = message.html_body;
  const rich = !ctx.fixture && !!html && html !== plainHtml(text) &&
    !(row.operation === 'schedule_create' && signedHtml(text, html));
  // An automation rule only ever writes a plain note. HTML there is unexpected.
  if (rich && (typeof html !== 'string' || (row.operation === 'email_forward' && row.triage_rule_name))) return null;
  let shown = text;
  if (rich) {
    try { shown = reviewText(html as string, text, labels); }
    catch { return null; }
  }
  const kept = row.operation === 'draft_send' ? draftFiles(message.attachments) : listed;
  const names = kept.map(file => file.name);
  const notes = ctx.fixture ? '' : reviewNotes(labels, {
    // A saved draft records its sender only when that is not the mailbox itself.
    from: source.from ? addresses([source.from], false)[0]
      : row.operation === 'draft_send' ? replyAddresses(message.from).join(', ') : undefined,
    replyTo: replyAddresses(message.reply_to),
    files: names,
  });
  const lines = notes ? notes.split('\n') : [];
  if (row.operation === 'email_forward') {
    const withFiles = source.include_attachments !== false || source.as_attachment === true;
    shown = forwardPreview(ctx.language, safe(row.triage_rule_name) ? row.triage_rule_name : '', withFiles, shown);
    lines.push(forwardFiles(ctx.language, withFiles));
  }
  const draft = fields({ ...message, body: [notes, shown].filter(Boolean).join('\n\n'), cc: message.cc ?? [], bcc: message.bcc ?? [],
    sendAt: row.send_at ? new Date(row.send_at).toISOString() : null }, ctx.fixture);
  // Only what the app may change is offered. A reply's subject and recipients come
  // from the original when it is sent, and a saved draft's files stay in the mailbox.
  // `locked`: the mail server cannot rewrite that draft without losing a part of it.
  const locked = row.operation === 'draft_send' && draftSnapshotFrom(source)?.locked === true;
  let split: HeldSplit | null = null;
  // A message whose words cannot be told apart is still shown and decided, just not edited.
  try { if (composed && !ctx.fixture && !locked) split = splitHeld(text, html, labels); } catch { /* Stays null. */ }
  const whole = editable && !rich && !notes;
  const fixed: Fixed[] = row.operation === 'email_reply' ? ['subject', 'to'] : [];
  if (row.operation === 'draft_send' || listed.length) fixed.push('attachments');
  const held = split && (!whole || split.html?.block) ? {
    split,
    edit: { body: split.body, ...(split.signature ? { signature: split.signature } : {}),
      ...(split.quote ? { quote: split.quote } : {}), ...(names.length ? { files: names } : {}),
      ...(fixed.length ? { fixed } : {}) } satisfies HeldEdit,
  } : undefined;
  const noEdit = row.operation === 'email_forward' ? 'forward' : locked ? 'draft' : 'formatting';
  return { draft, lines, kept, editable: whole, held, noEdit, rich: rich ? { html: html as string, text } : undefined } as const;
}

function pending(ctx: MobileContext) {
  return ctx.db.from('send_approvals')
    .select('*,inboxes!inner(visibility,owner_user_id,status)', { count: 'exact' })
    .eq('workspace_id', ctx.workspaceId).in('inbox_id', ctx.inboxIds)
    .is('inboxes.deleted_at', null).is('inboxes.parked_at', null)
    .eq('status', 'pending').or('expires_at.is.null,expires_at.gt.now');
}

// The test account never enters the mail dispatcher, even if given a valid
// encrypted provider payload. Ordinary accounts cannot act on fixture rows.
function inert(ctx: MobileContext, row: Row) {
  return row.requested_by === ctx.userId && row.operation === 'email_send' && row.payload_encrypted &&
    record(row.payload) && !Object.keys(row.payload).length && row.api_key_id === null &&
    row.dispatch_scheduled_send_id === null && row.request_notice_at && row.reminder_notice_at &&
    row.queued_notice_at && row.failed_notice_at && row.expires_at;
}

export function present(ctx: MobileContext, row: Row) {
  if (!row.inboxes || row.workspace_id !== ctx.workspaceId || !ctx.inboxIds.includes(row.inbox_id) ||
      row.status !== 'pending' || isExpired(row) || (ctx.fixture && !inert(ctx, row))) return null;
  const access = approvalAccess(ctx.role, ctx.userId, row.inboxes, row.hold_reason, true);
  if (access.hidden || access.redacted) return null;
  const summary = readSummary(row.summary);
  const ends = Date.parse(row.expires_at ?? '');
  // True of the request whether or not its message can be shown.
  const known = {
    kind: 'approval' as const, id: row.id, revision: row.revision, createdAt: row.created_at, mailboxId: row.inbox_id,
    ...(Number.isFinite(ends) && { expiresAt: new Date(ends).toISOString() }),
  };
  const item: AttentionItem = {
    ...known, subject: safe(summary.subject) ? summary.subject : 'Send awaiting approval',
    recipients: [], canDecide: false,
  };
  const readonly = { item, files: [] as StoredFile[], source: null, split: undefined as HeldSplit | undefined, rich: undefined };
  if (ctx.role === 'viewer') return readonly;
  const source = ctx.fixture ? summary : readPayload(row);
  if (!source || (!ctx.fixture && source.inbox_id !== row.inbox_id)) return readonly;
  try {
    const stored = ctx.fixture && source.mobile_files
      ? readPayload({ payload: source.mobile_files, payload_encrypted: true }) : source;
    if (!stored || (source.mobile_files && !Array.isArray(stored.attachments))) return readonly;
    const { files, listed } = ctx.fixture ? { files: filesFor(stored.attachments), listed: [] } : carried(stored.attachments);
    const preview = projection(ctx, row, source, summary, listed);
    if (!preview) return readonly;
    const { draft } = preview;
    const allowed = access.canDecide && (row.hold_reason !== 'recipient_rule' || canDecide(ctx.role));
    const mayEdit = allowed && row.requested_by === ctx.userId && row.inboxes.status === 'active';
    const editable = preview.editable && mayEdit;
    item.canDecide = allowed;
    item.subject = draft.subject;
    item.recipients = draft.to;
    item.draft = { ...draft, editable, attachments: metadata(files) };
    if (files.length || preview.kept.length) item.files = files.length ? item.draft.attachments.map(({ name, size }) => ({ name, bytes: size })) : preview.kept;
    if (mayEdit && preview.held) item.edit = preview.held.edit;
    if (allowed && !editable && !item.edit) item.noEdit = row.inboxes.status !== 'active' ? 'mailbox' : mayEdit ? preview.noEdit : 'requester';
    if (preview.rich && hasFormatting(preview.rich.html)) item.formatted = true;
    if (row.operation === 'email_forward') item.forward = true;
    if (row.operation === 'draft_send' && allowed) item.saved = true;
    if (preview.lines.length) item.notes = preview.lines;
    if (hasSenderWarning(row.no_approval_wait_reason)) item.senderWarning = row.no_approval_wait_reason!;
    return { item, files, source, split: item.edit && preview.held?.split, rich: preview.rich };
  } catch (error) {
    // One request that cannot be read never takes the others with it.
    if (!(error instanceof MobileError)) console.error('[mobile] approval could not be shown', row.id, (error as Error)?.name);
    return { ...readonly, item: { ...known, subject: item.subject, recipients: [], canDecide: false } };
  }
}

export async function readApprovals(ctx: MobileContext, askers?: Askers): Promise<AttentionItem[]> {
  if (!ctx.inboxIds.length) return [];
  const { data, error, count } = await pending(ctx).order('created_at', { ascending: false });
  if (error || !data || data.length !== count) throw new MobileError(503);
  return data.flatMap(row => {
    const item = present(ctx, row)?.item;
    if (item) askers?.set(row.id, row);
    return item ?? [];
  });
}

// A notification is a locator, never authority. Match the wire strings
// exactly (including sub-millisecond precision) and repeat push eligibility.
export async function notificationApproval(ctx: MobileContext, input: unknown) {
  if (!record(input) || Object.keys(input).length !== 5) throw new MobileError(400);
  const { userId, workspaceId, id, createdAt, revision } = input;
  if (typeof userId !== 'string' || typeof workspaceId !== 'string' ||
      typeof id !== 'string' || !uuid.test(id) || typeof createdAt !== 'string' ||
      !Number.isFinite(Date.parse(createdAt)) || typeof revision !== 'string' ||
      !/^[1-9][0-9]*$/.test(revision) || !Number.isSafeInteger(Number(revision))) throw new MobileError(400);
  if (userId !== ctx.userId || workspaceId !== ctx.workspaceId || !ctx.inboxIds.length) throw new MobileError(409);
  // Keep all display fields in this single statement. The nested preference
  // join is optional and scoped to this reader, never the mailbox owner.
  const { data, error } = await ctx.db.from('send_approvals')
    .select(`*,workspaces!inner(chat_send_confirm_enabled),
      inboxes!inner(id,visibility,owner_user_id,status,email_address,provider,send_review_mode,send_approval_required,
        push_preferences(user_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone))`)
    .eq('workspace_id', ctx.workspaceId).eq('inboxes.workspace_id', ctx.workspaceId)
    .in('inbox_id', ctx.inboxIds).is('workspaces.deleted_at', null)
    .is('inboxes.deleted_at', null).is('inboxes.parked_at', null)
    .eq('inboxes.push_preferences.user_id', ctx.userId)
    .eq('status', 'pending').or('expires_at.is.null,expires_at.gt.now')
    .eq('id', id).eq('revision', Number(revision)).maybeSingle();
  if (error) throw new MobileError(503);
  if (!data || data.id !== id || data.created_at !== createdAt || String(data.revision) !== revision)
    throw new MobileError(409);
  const review = present(ctx, data);
  if (!review?.item.draft || !review.item.canDecide || data.inboxes.id !== review.item.mailboxId)
    throw new MobileError(409);
  return { item: review.item, box: data.inboxes, chatEnabled: data.workspaces.chat_send_confirm_enabled, row: data };
}

// The exact version on the person's screen.
function locator({ id, mailboxId, createdAt, revision }: Record<string, unknown>): Key {
  if (typeof id !== 'string' || !uuid.test(id) || typeof mailboxId !== 'string' || !uuid.test(mailboxId) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) throw new MobileError(400);
  return { id, mailboxId, createdAt, revision };
}

export async function loadRevision(ctx: MobileContext, body: Record<string, unknown>) {
  const { id, mailboxId, createdAt, revision } = locator(body);
  if (!ctx.inboxIds.includes(mailboxId)) throw new MobileError(403, 'not_allowed');
  const { data, error } = await pending(ctx).eq('id', id).maybeSingle();
  if (error) throw new MobileError(503);
  if (!data) throw new MobileError(409);
  if (data.created_at !== createdAt || data.inbox_id !== mailboxId || data.revision !== revision)
    throw new MobileError(409, 'changed');
  const result = present(ctx, data);
  if (!result?.source || !result.item.draft) throw new MobileError(403, 'not_allowed');
  return { ...result, source: result.source, row: data };
}

function edited(input: unknown, fixture: boolean) {
  if (!record(input) || Object.keys(input).length !== ('attachments' in input ? 7 : 6)) throw new MobileError(400);
  const draft = fields(input, fixture);
  const { sendAt } = draft;
  if (sendAt && (Date.parse(sendAt) <= Date.now() || new Date(sendAt).toISOString() !== sendAt))
    throw new MobileError(400);
  return { draft, attachments: input.attachments };
}

function edit(ctx: MobileContext, input: unknown, prior: StoredFile[], source: Record<string, unknown>, split?: HeldSplit) {
  const { draft, attachments } = edited(input, ctx.fixture);
  const { subject, to, cc, bcc, body, sendAt } = draft;
  const files = filesFor(attachments, prior);
  if (ctx.fixture) return {
    send_at: sendAt, summary: { ...draft, ...(files.length ? { mobile_files: sealed({ attachments: files }) } : {}) },
  };
  const next = { ...source, subject, to, cc, bcc, body, attachments: files,
    ...(source.html_body ? { html_body: plainHtml(body) } : {}) };
  // A build that shows the signature as part of the message, and left it alone.
  if (split?.html?.block && split.tail.trim() && body.endsWith(split.tail))
    next.html_body = composeHeld(split, body.slice(0, -split.tail.length)).html!;
  return {
    send_at: sendAt, payload_encrypted: true, payload: sealed(next),
    summary: sealed({ to, cc, subject, bcc_count: bcc.length, attachment_count: files.length }),
  };
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

// `draft.body` is only the person's own words. The signature, the quoted original,
// a reply's threading and every field the app has no row for come from the
// stored request, never from the phone.
async function keepEdit(ctx: MobileContext, { row, item, files: prior, source, split }: Loaded, input: unknown) {
  if (!item.edit || !item.draft || !split) throw new MobileError(403);
  const { draft, attachments } = edited(input, false);
  const { subject, to, cc, bcc, sendAt } = draft;
  const fixed = item.edit.fixed ?? [];
  if ((fixed.includes('subject') && subject !== item.draft.subject) ||
      (fixed.includes('to') && !sameList(to, item.draft.to))) throw new MobileError(400);
  if (fixed.includes('attachments') && attachments !== undefined && (!Array.isArray(attachments) || attachments.length)) throw new MobileError(400);
  const { text, html } = composeHeld(split, draft.body.replace(/\r\n/g, '\n').trimEnd());
  const summary = readSummary(row.summary);

  if (row.operation === 'draft_send') {
    const snapshot = { ...record(source.draft_snapshot) ? source.draft_snapshot : {}, subject, to, cc, bcc, body_text: text, body_html: html };
    reviewable(ctx, row, { ...source, draft_snapshot: snapshot }, summary);
    // The recorded copy holds this much. A longer one could not be reviewed again.
    if ([text, html ?? ''].some(part => Buffer.byteLength(part) > 60_000)) throw new MobileError(400);
    return editHeldDraft({ approval_id: row.id, workspace_id: ctx.workspaceId, created_at: row.created_at, revision: row.revision,
      to, cc, bcc, subject, text, html, send_at: sendAt });
  }

  const files = fixed.includes('attachments') ? source.attachments as unknown[] : filesFor(attachments, prior);
  const reply = row.operation === 'email_reply';
  const next = { ...source, ...(reply ? {} : { subject, to }), cc, bcc, body: text, attachments: files,
    ...(html === null ? {} : { html_body: html }) };
  const nextSummary = { ...(reply ? summary : { to, subject }), cc, bcc_count: bcc.length, attachment_count: files.length };
  reviewable(ctx, row, next, nextSummary);
  await save(ctx, row, { send_at: sendAt, payload_encrypted: true, payload: sealed(next), summary: sealed(nextSummary) });
}

// Never save what this person could not then read, approve or edit again. New
// words can turn a message with a kept part into an ordinary one, or back.
// The lines above them count as well, such as the one with its listed files.
function reviewable(ctx: MobileContext, row: Row, source: Record<string, unknown>, summary: Record<string, unknown>) {
  const next = projection(ctx, row, source, summary, carried(source.attachments).listed);
  if (!next?.held && !next?.editable) throw new MobileError(400);
}

// Conditional on the version that was loaded, whoever else is writing.
async function save(ctx: MobileContext, row: Row, patch: Database['public']['Tables']['send_approvals']['Update']) {
  let query = ctx.db.from('send_approvals').update(patch)
    .eq('workspace_id', ctx.workspaceId).eq('inbox_id', row.inbox_id).eq('id', row.id)
    .eq('created_at', row.created_at).eq('revision', row.revision).eq('status', 'pending')
    .or('expires_at.is.null,expires_at.gt.now');
  if (ctx.fixture) {
    query = query.eq('payload_encrypted', true).eq('payload', '{}').eq('operation', 'email_send')
      .eq('requested_by', ctx.userId).is('api_key_id', null).is('dispatch_scheduled_send_id', null)
      .not('request_notice_at', 'is', null).not('reminder_notice_at', 'is', null)
      .not('queued_notice_at', 'is', null).not('failed_notice_at', 'is', null);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw new MobileError(503);
  if (!data) throw new MobileError(409);
}

type Loaded = Awaited<ReturnType<typeof loadRevision>>;

// The one way the phone decides, alone or in a batch.
async function decide(ctx: MobileContext, { row, item }: Loaded, action: 'approve' | 'reject',
  shared?: { kick: false; allowance: ForwardAllowance }) {
  if (!item.canDecide) throw new MobileError(403, 'not_allowed');
  if (action === 'approve') {
    if (row.inboxes?.status !== 'active') throw new MobileError(409, 'mailbox');
    if (row.send_at && Date.parse(row.send_at) <= Date.now()) throw new MobileError(409, 'late');
  }
  if (ctx.fixture) return save(ctx, row, {
    status: action === 'approve' ? 'approved' : 'rejected', decided_by: ctx.userId,
    decided_at: new Date().toISOString(), decision_note: 'Staging simulation. No delivery.',
  });
  const outcome = await decideApproval({
    db: ctx.db, userId: ctx.userId, workspaceId: ctx.workspaceId, via: 'mobile_app',
    decision: action, approvalId: row.id,
    revision: item.revision, rendered: { mailboxId: item.mailboxId, createdAt: item.createdAt }, ...shared,
  });
  if (!outcome.ok) throw new MobileError(outcome.status, outcome.code);
}

export async function changeApproval(ctx: MobileContext, body: unknown) {
  if (!record(body) || !['approve', 'reject', 'edit'].some(action => action === body.action) ||
      Object.keys(body).length !== (body.action !== 'edit' ? 5 : 'keep' in body ? 7 : 6) ||
      ('keep' in body && body.keep !== true)) throw new MobileError(400);
  const loaded = await loadRevision(ctx, body);
  if (body.action !== 'edit') return decide(ctx, loaded, body.action === 'approve' ? 'approve' : 'reject');
  const { row, item, files, source, split } = loaded;
  if (body.keep) return keepEdit(ctx, loaded, body.draft);
  if (!item.canDecide || !item.draft?.editable) throw new MobileError(403);
  await save(ctx, row, edit(ctx, body.draft, files, source, split));
}

/** Whether the saved draft on the person's screen is still the one in the mailbox. */
export async function checkHeld(ctx: MobileContext, body: Record<string, unknown>) {
  const { row, item } = await loadRevision(ctx, body);
  if (!item.saved) throw new MobileError(400);
  if (row.inboxes?.status !== 'active') throw new MobileError(409, 'mailbox');
  return checkHeldDraft({ approval_id: row.id, workspace_id: ctx.workspaceId, created_at: row.created_at, revision: row.revision });
}

/** Per request. The app sends larger selections as several requests (batch.ts). */
export const BATCH_MAX = 50;
// Each decision is a few short indexed statements, so 50 take about ten rounds.
const BATCH_PARALLEL = 5;
// No decision starts after this. The app waits 35 seconds for the answer.
const BATCH_START_MS = 15_000;

/**
 * done         decided by this person just now, and for an approval its send is queued
 * handled      decided, or gone, before it
 * changed      edited since it was shown
 * expired, not_allowed, mailbox (disconnected), late (send time passed), limit (plan), review (sender warning)
 * paused, daily (sending is on hold, or at its daily limit)
 * failed       certainly still waiting
 * unknown      this request may or may not have decided it
 */
export type BatchOutcome = 'done' | 'handled' | 'changed' | 'expired' | 'not_allowed' | 'mailbox' | 'late' |
  'limit' | 'review' | 'paused' | 'daily' | 'failed' | 'unknown';
const refusals: Record<string, BatchOutcome> = {
  changed: 'changed', expired: 'expired', not_allowed: 'not_allowed', not_sendable: 'not_allowed',
  mailbox: 'mailbox', late: 'late', usage_limit: 'limit', review: 'review', paused: 'paused', daily: 'daily',
};

/**
 * Many decisions, one request. Every item goes through the same load, checks and
 * claim as a single decision, so one refusal never touches another item. The
 * claim (pending, this revision) is what makes repeating the request safe.
 */
export async function decideBatch(ctx: MobileContext, body: unknown, now = Date.now) {
  if (!record(body) || Object.keys(body).length !== 2 || (body.action !== 'approve' && body.action !== 'reject') ||
      !Array.isArray(body.items) || !body.items.length || body.items.length > BATCH_MAX) throw new MobileError(400);
  const action = body.action;
  const keys = body.items.map(item => {
    if (!record(item) || Object.keys(item).length !== 4) throw new MobileError(400);
    return locator(item);
  });
  if (new Set(keys.map(key => key.id.toLowerCase())).size !== keys.length) throw new MobileError(400);

  const started = now();
  const shared = { kick: false, allowance: forwardAllowance(ctx.db, ctx.workspaceId) } as const;
  const outcomes = new Map<string, BatchOutcome>();
  let immediate = false;
  const boxes = [...new Set(keys.map(key => key.mailboxId))].filter(id => ctx.inboxIds.includes(id));
  const brakes = action === 'approve' && !ctx.fixture ? await sendingBrakes(ctx.db, ctx.workspaceId, boxes) : undefined;
  async function one(key: Key) {
    if (now() - started >= BATCH_START_MS) { outcomes.set(key.id, 'failed'); return; }
    try {
      const loaded = await loadRevision(ctx, key);
      // As on the web, a sender that failed its checks is looked at on its own.
      if (action === 'approve' && hasSenderWarning(loaded.row.no_approval_wait_reason)) throw new MobileError(409, 'review');
      const giveBack = brakes && braked(brakes, loaded.row);
      try { await decide(ctx, loaded, action, shared); }
      catch (error) { giveBack?.(); throw error; }
      outcomes.set(key.id, 'done');
      if (action === 'approve' && !ctx.fixture && !loaded.row.send_at) immediate = true;
    } catch (error) {
      const outcome = error instanceof MobileError && error.reason ? refusals[error.reason] : undefined;
      if (outcome) outcomes.set(key.id, outcome);
    }
  }
  const queue = [...keys];
  await Promise.all(Array.from({ length: BATCH_PARALLEL }, async () => {
    for (let key = queue.shift(); key; key = queue.shift()) await one(key);
  }));

  const unclear = keys.filter(key => !outcomes.has(key.id));
  await Promise.all([
    immediate && kickDispatch(ctx.db),
    unclear.length && settle(ctx, unclear, started, action).then(found => found.forEach((outcome, id) => outcomes.set(id, outcome))),
  ]);
  return {
    results: keys.map(({ id }) => ({ id, outcome: outcomes.get(id) ?? 'unknown' })),
    mailboxes: [...new Set(keys.filter(key => ['done', 'unknown'].includes(outcomes.get(key.id) ?? 'unknown')).map(key => key.mailboxId))],
  };
}

// As "Approve all" on the web: what could only sit there approved and unsent stays
// waiting, where it can still be denied. A later schedule is not held by a pause or
// by today's limit. Returns how to give the room back.
function braked({ frozen, paused, leftToday }: SendingBrakes, row: Row) {
  if (frozen) throw new MobileError(409, 'paused');
  if (row.send_at) return;
  if (paused.has(row.inbox_id)) throw new MobileError(409, 'paused');
  const left = leftToday.get(row.inbox_id) ?? 0;
  if (left <= 0) throw new MobileError(409, 'daily');
  leftToday.set(row.inbox_id, left - 1);
  return () => { leftToday.set(row.inbox_id, (leftToday.get(row.inbox_id) ?? 0) + 1); };
}

// Rows that were gone, or whose write had no clear answer. Read what they are now.
async function settle(ctx: MobileContext, keys: Key[], started: number, action: 'approve' | 'reject') {
  const found = new Map<string, BatchOutcome>();
  const { data, error } = await ctx.db.from('send_approvals')
    .select('id,inbox_id,status,revision,created_at,expires_at,decided_by,decided_at')
    .eq('workspace_id', ctx.workspaceId).in('inbox_id', ctx.inboxIds).in('id', keys.map(key => key.id));
  if (error) return found;
  const own: typeof data = [];
  for (const key of keys) {
    const row = data.find(candidate => candidate.id === key.id);
    if (!row) found.set(key.id, 'handled');
    else if (row.status === 'expired' || (row.status === 'pending' && isExpired(row))) found.set(key.id, 'expired');
    else if (row.status === 'pending') found.set(key.id, row.revision !== key.revision || row.created_at !== key.createdAt ||
      row.inbox_id !== key.mailboxId ? 'changed' : 'failed');
    else if (row.decided_by !== ctx.userId || !row.decided_at || Date.parse(row.decided_at) < started - 1000) found.set(key.id, 'handled');
    else own.push(row);
  }
  // This person's own decision, just now. An approval is only done with its send queued.
  const sends = action === 'approve' && !ctx.fixture && own.length ? await ctx.db.from('scheduled_sends').select('payload')
    .eq('workspace_id', ctx.workspaceId).eq('payload_encrypted', false).in('status', ['pending', 'sending', 'sent'])
    .in('payload->>approval_id', own.map(row => row.id)) : undefined;
  const queued = new Set(sends?.data?.map(({ payload }) => record(payload) ? payload.approval_id : undefined));
  for (const row of own) found.set(row.id, row.status !== (action === 'approve' ? 'approved' : 'rejected') ? 'handled'
    : sends && !queued.has(row.id) ? 'unknown' : 'done');
  return found;
}
