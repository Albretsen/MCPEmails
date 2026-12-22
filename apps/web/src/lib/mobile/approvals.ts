import { approvalAccess } from '@/lib/approvals/access';
import { canDecide, decideApproval, isExpired } from '@/lib/approvals/decide';
import { forwardPreview } from './forward-preview';
import { reviewLabels, reviewNotes } from './review-notes';
import { reviewText } from './review-text';
import { draftSnapshotFrom, readPayload, readSummary } from '@/lib/approvals/payload';
import { encryptToken } from '@/lib/crypto';
import { neutralizeText } from '@/lib/textSafety';
import type { Database } from '@/types/database.types';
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
  draft?: Fields & { editable: boolean; attachments: ReturnType<typeof metadata> };
};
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

// Same conversion as signature-compose.ts#plainTextBodyToHtml. A plain edit
// cannot leave behind a different HTML message for the recipient.
function plainHtml(body: string) {
  return body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>\n');
}

function replyAddresses(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  return addresses((Array.isArray(value) ? value : [value])
    .map(v => typeof v === 'string' ? v.match(/<([^<>\s]+)>$/)?.[1] ?? v : v), false);
}

// A provider draft's files stay with the provider: names only, no download.
function draftFiles(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50) throw new MobileError(400);
  return value.map(file => {
    const name = typeof file === 'string' ? file : record(file) ? file.filename ?? file.name : undefined;
    if (!safe(name)) throw new MobileError(400);
    return name;
  });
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
function projection(ctx: MobileContext, row: Row, source: Record<string, unknown>, summary: Record<string, unknown>) {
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
  const notes = ctx.fixture ? '' : reviewNotes(labels, {
    from: source.from ? addresses([source.from], false)[0] : undefined,
    replyTo: replyAddresses(message.reply_to),
    files: row.operation === 'draft_send' ? draftFiles(message.attachments) : [],
  });
  if (row.operation === 'email_forward') shown =
    forwardPreview(ctx.language, safe(row.triage_rule_name) ? row.triage_rule_name : '', source.include_attachments !== false || source.as_attachment === true, shown);
  const draft = fields({ ...message, body: [notes, shown].filter(Boolean).join('\n\n'), cc: message.cc ?? [], bcc: message.bcc ?? [],
    sendAt: row.send_at ? new Date(row.send_at).toISOString() : null }, ctx.fixture);
  return { draft, editable: editable && !rich && !notes };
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
  const item: AttentionItem = {
    kind: 'approval', id: row.id, revision: row.revision, createdAt: row.created_at,
    mailboxId: row.inbox_id, subject: safe(summary.subject) ? summary.subject : 'Send awaiting approval',
    recipients: [], canDecide: false,
  };
  const readonly = { item, files: [] as StoredFile[], source: null };
  if (ctx.role === 'viewer') return readonly;
  const source = ctx.fixture ? summary : readPayload(row);
  if (!source || (!ctx.fixture && source.inbox_id !== row.inbox_id)) return readonly;
  try {
    const preview = projection(ctx, row, source, summary);
    if (!preview) return readonly;
    const { draft } = preview;
    const stored = ctx.fixture && source.mobile_files
      ? readPayload({ payload: source.mobile_files, payload_encrypted: true }) : source;
    if (!stored || (source.mobile_files && !Array.isArray(stored.attachments))) return readonly;
    const files = filesFor(stored.attachments);
    const allowed = access.canDecide && (row.hold_reason !== 'recipient_rule' || canDecide(ctx.role));
    const editable = preview.editable && allowed && row.requested_by === ctx.userId && row.inboxes.status === 'active';
    item.canDecide = allowed;
    item.subject = draft.subject;
    item.recipients = draft.to;
    item.draft = { ...draft, editable, attachments: metadata(files) };
    return { item, files, source };
  } catch (error) {
    if (error instanceof MobileError) return readonly;
    throw error;
  }
}

export async function readApprovals(ctx: MobileContext): Promise<AttentionItem[]> {
  if (!ctx.inboxIds.length) return [];
  const { data, error, count } = await pending(ctx).order('created_at', { ascending: false });
  if (error || !data || data.length !== count) throw new MobileError(503);
  return data.flatMap(row => present(ctx, row)?.item ?? []);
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
  return { item: review.item, box: data.inboxes, chatEnabled: data.workspaces.chat_send_confirm_enabled };
}

export async function loadRevision(ctx: MobileContext, body: Record<string, unknown>) {
  const { id, mailboxId, createdAt, revision } = body;
  if (typeof id !== 'string' || !uuid.test(id) || typeof mailboxId !== 'string' || !uuid.test(mailboxId) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      !Number.isSafeInteger(revision) || Number(revision) < 1) throw new MobileError(400);
  if (!ctx.inboxIds.includes(mailboxId)) throw new MobileError(403);
  const { data, error } = await pending(ctx).eq('id', id).maybeSingle();
  if (error) throw new MobileError(503);
  if (!data || data.created_at !== createdAt || data.inbox_id !== mailboxId || data.revision !== revision)
    throw new MobileError(409);
  const result = present(ctx, data);
  if (!result?.source || !result.item.draft) throw new MobileError(403);
  return { ...result, source: result.source, row: data };
}

function edit(ctx: MobileContext, input: unknown, prior: StoredFile[], source: Record<string, unknown>) {
  if (!record(input) || Object.keys(input).length !== ('attachments' in input ? 7 : 6)) throw new MobileError(400);
  const draft = fields(input, ctx.fixture);
  const { subject, to, cc, bcc, body, sendAt } = draft;
  if (sendAt && (Date.parse(sendAt) <= Date.now() || new Date(sendAt).toISOString() !== sendAt))
    throw new MobileError(400);
  const files = filesFor(input.attachments, prior);
  if (ctx.fixture) return {
    send_at: sendAt, summary: { ...draft, ...(files.length ? { mobile_files: sealed({ attachments: files }) } : {}) },
  };
  const next = { ...source, subject, to, cc, bcc, body, attachments: files,
    ...(source.html_body ? { html_body: plainHtml(body) } : {}) };
  return {
    send_at: sendAt, payload_encrypted: true, payload: sealed(next),
    summary: sealed({ to, cc, subject, bcc_count: bcc.length, attachment_count: files.length }),
  };
}

export async function changeApproval(ctx: MobileContext, body: unknown) {
  if (!record(body) || !['approve', 'reject', 'edit'].some(action => action === body.action) ||
      Object.keys(body).length !== (body.action === 'edit' ? 6 : 5)) throw new MobileError(400);
  const { row, item, files, source } = await loadRevision(ctx, body);
  if (!item.canDecide || (body.action === 'edit' && !item.draft?.editable)) throw new MobileError(403);
  if (body.action === 'approve' && (row.inboxes.status !== 'active' ||
      (row.send_at && Date.parse(row.send_at) <= Date.now()))) throw new MobileError(409);

  if (!ctx.fixture && body.action !== 'edit') {
    const outcome = await decideApproval({
      db: ctx.db, userId: ctx.userId, workspaceId: ctx.workspaceId, via: 'review_page',
      decision: body.action === 'approve' ? 'approve' : 'reject', approvalId: row.id,
      revision: item.revision, rendered: { mailboxId: item.mailboxId, createdAt: item.createdAt },
    });
    if (!outcome.ok) throw new MobileError(outcome.status);
    return;
  }

  const patch = body.action === 'edit' ? edit(ctx, body.draft, files, source) : {
    status: body.action === 'approve' ? 'approved' : 'rejected', decided_by: ctx.userId,
    decided_at: new Date().toISOString(), decision_note: 'Staging simulation. No delivery.',
  };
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
