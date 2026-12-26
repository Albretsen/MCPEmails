import { forwardPreview } from './forward-preview';
import { approvalAccess, RECIPIENT_RULE_HOLD_REASON } from '@/lib/approvals/access';
import { canDecide } from '@/lib/approvals/decide';
import { isRuleForward, renewable, renewablePayload, renewExpired } from '@/lib/approvals/renew';
import { canManageMailbox } from '@/lib/workspace/roles';
import { deliveryReasonFromDetail, provablyNotSent } from '@/lib/approvals/delivery';
import { draftSnapshotFrom, readPayload, readSummary } from '@/lib/approvals/payload';
import { neutralizeText } from '@/lib/textSafety';
import type { Database } from '@/types/database.types';
import { BATCH_MAX } from './approvals.ts';
import type { Askers } from './assistants.ts';
import { MobileError, type MobileContext } from './auth.ts';
import { connectionStatus } from './connection.ts';
import { fileRef } from './files.ts';

type Tables = Database['public']['Tables'];
type Box = Pick<Tables['inboxes']['Row'], 'id' | 'status' | 'visibility' | 'owner_user_id'>;
type Send = Pick<Tables['scheduled_sends']['Row'],
  'workspace_id' | 'id' | 'inbox_id' | 'created_at' | 'updated_at' | 'status' | 'payload' | 'payload_encrypted' |
  'created_by' | 'send_at' | 'sent_at' | 'retry_after' | 'error_detail'>;
type Decision = Pick<Tables['send_approvals']['Row'], 'id' | 'inbox_id' | 'created_at' | 'status' | 'decided_at' |
  'decided_by' | 'expires_at' | 'send_at' | 'revision' | 'summary' | 'payload' | 'payload_encrypted' | 'operation' | 'triage_rule_name' |
  'triage_rule_id' | 'api_key_id' | 'hold_reason'>;
const simulated = 'mobile-fixture:scheduled';
// A draft that a person sent from the phone's Drafts tab, recorded by
// supabase/functions/client-api/mobile-drafts.ts. Only the addresses, the subject
// and the file names are kept, so it can never be sent again from here.
const phoneSend = (row: { error_detail: string | null }) => !!row.error_detail?.startsWith('phone_draft');
// The cause follows it (supabase/functions/client-api/send-refusal.ts).
const phoneNotSent = 'phone_draft_not_sent';
const notSentLines: Record<string, string> = {
  reconnect: 'Check the mailbox connection.',
  recipients: 'A recipient was refused. No email was sent.',
  recipient_refused: 'A recipient was refused. No email was sent.',
  recipient_not_allowed: 'A recipient was refused. No email was sent.',
  limit: 'The sending limit was reached. No email was sent.',
  too_large: 'The email was too large. No email was sent.',
  server_unreachable: 'The email provider could not be reached. No email was sent.',
  server_busy: 'The email provider could not be reached. No email was sent.',
  // Approved and scheduled sends (approvals/delivery.ts).
  mailbox: 'Check the mailbox connection.',
  provider_quota: 'The sending limit was reached. No email was sent.',
};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (v: unknown) => typeof v === 'string' ? neutralizeText(v).replace(/[\r\n\t]/g, ' ').trim().slice(0, 500) : '';
const list = (v: unknown) => Array.isArray(v) ? v.slice(0, 100).map(line).filter(Boolean) : [];
const decisions = 'id,inbox_id,created_at,status,decided_at,decided_by,expires_at,send_at,revision,summary,payload,payload_encrypted,operation,triage_rule_name,triage_rule_id,api_key_id,hold_reason';

// Who may decide it may put it back up. The phone's rule for deciding (approvals.ts).
function decides(ctx: MobileContext, box: Pick<Box, 'visibility' | 'owner_user_id'>, holdReason: string | null) {
  const access = approvalAccess(ctx.role, ctx.userId, box, holdReason, true);
  return ctx.role !== 'viewer' && !access.hidden && !access.redacted && access.canDecide &&
    (holdReason !== RECIPIENT_RULE_HOLD_REASON || canDecide(ctx.role));
}

// Which expired requests can be put back up for approval, and which already were.
// Only what the phone offers: renewExpired checks all of it again. A failed read offers nothing.
async function renewals(ctx: MobileContext, boxes: Box[], rows: Decision[]) {
  const result = { offered: new Set<string>(), renewed: new Map<string, string>() };
  const expired = rows.filter(row => renewable(ctx.fixture ? { ...row, api_key_id: 'fixture' } : row) &&
    boxes.some(box => box.id === row.inbox_id && decides(ctx, box, row.hold_reason)));
  if (!expired.length) return result;
  const some = (values: (string | null)[]) => [...new Set(values.filter(value => value !== null))];
  const keyIds = some(expired.map(row => row.api_key_id));
  const ruleIds = some(expired.filter(isRuleForward).map(row => row.triage_rule_id));
  const [next, keys, rules] = await Promise.all([
    ctx.db.from('send_approvals').select('id,reforward_of').eq('workspace_id', ctx.workspaceId).in('reforward_of', expired.map(row => row.id)),
    keyIds.length && !ctx.fixture ? ctx.db.from('api_keys').select('id').eq('workspace_id', ctx.workspaceId).in('id', keyIds).is('deleted_at', null) : null,
    ruleIds.length ? ctx.db.from('triage_rules').select('id').eq('workspace_id', ctx.workspaceId).in('id', ruleIds).is('deleted_at', null) : null,
  ]);
  if (next.error || keys?.error || rules?.error) return result;
  for (const row of next.data) if (row.reforward_of) result.renewed.set(row.reforward_of, row.id);
  const live = new Set([...keys?.data ?? [], ...rules?.data ?? []].map(row => row.id));
  for (const row of expired) if (!result.renewed.has(row.id) && (ctx.fixture || !row.api_key_id || live.has(row.api_key_id)) &&
    (!isRuleForward(row) || live.has(row.triage_rule_id ?? ''))) result.offered.add(row.id);
  return result;
}

function details(ctx: MobileContext, contents: boolean, approval?: Decision, send?: Send, offered = false) {
  const summary = readSummary(approval?.summary);
  const payload = ctx.role === 'viewer' ? null : ctx.fixture ? summary : readPayload(approval ?? send);
  const draft = (approval?.operation === 'draft_send' ? draftSnapshotFrom(payload) : payload) ?? summary;
  const body = approval?.operation === 'email_forward' && payload
    ? forwardPreview(ctx.language, line(approval.triage_rule_name), payload.include_attachments !== false || payload.as_attachment === true,
      typeof payload.body === 'string' ? payload.body : '')
    : approval?.operation === 'draft_send' ? draft.body_text : draft.body;
  const listed = ctx.role === 'viewer' ? undefined : ctx.fixture && draft.mobile_files
    ? readPayload({ payload: draft.mobile_files, payload_encrypted: true })?.attachments : draft.attachments;
  const files = (Array.isArray(listed) ? listed.slice(0, 50) : []).flatMap(f => {
    const name = line(f?.filename ?? f?.name);
    // Only names and sizes are kept of a saved draft: its files stay in the mailbox.
    const base64 = typeof f?.data === 'string' && f.data ? f.data as string : undefined;
    return name ? [{ name, base64, mime: line(f.mime_type), bytes: base64 ? Buffer.byteLength(base64, 'base64') : Number(f.size_bytes) || null }] : [];
  });
  return {
    canRenew: offered && (ctx.fixture || !!renewablePayload(approval!, payload)) || undefined,
    // Never empty: every build refuses the whole answer then. What a send was about is deleted after a week.
    subject: line(draft.subject) || line(summary.subject) || (send && phoneSend(send) ? payload ? 'No subject' : 'Email' : 'Scheduled email'),
    recipients: list(draft.to ?? summary.to), cc: list(draft.cc ?? summary.cc), bcc: ctx.role === 'viewer' ? [] : list(draft.bcc),
    body: ctx.role !== 'viewer' && typeof body === 'string' && body.length <= 20000 && !body.includes('\0') ? body : undefined,
    attachmentNames: files.map(file => file.name),
    // `open`: the app can ask for it (activityFile).
    ...(files.length ? { files: files.map(({ name, bytes, base64 }) => ({ name, bytes, ...(base64 ? { open: true } : {}) })) } : {}),
    ...(contents ? { contents: files } : {}),
  };
}

function linked(ctx: MobileContext, row: Send) {
  if (ctx.fixture) return row.id;
  const p = row.payload;
  return !row.payload_encrypted && record(p) && Object.keys(p).length === 1 &&
    typeof p.approval_id === 'string' && uuid.test(p.approval_id) ? p.approval_id : undefined;
}

export function sendState(ctx: MobileContext, box: Box, row: Send) {
  const fixture = ctx.fixture;
  const inert = row.created_by === ctx.userId && row.payload_encrypted && record(row.payload) &&
    !Object.keys(row.payload).length && row.retry_after === null;
  const queued = fixture ? row.status === 'cancelled' && row.error_detail === simulated : row.status === 'pending';
  const status = row.sent_at || row.status === 'sent' ? 'sent' : queued ? 'scheduled' :
    row.status === 'error' ? 'failed' : row.status === 'sending' ? 'sending' : 'cancelled';
  const own = !fixture && phoneSend(row);
  const refused = own && row.error_detail!.split(' ')[0] === phoneNotSent;
  const allowed = !own && ctx.inboxIds.includes(row.inbox_id) && box.id === row.inbox_id &&
    row.workspace_id === ctx.workspaceId && canManageMailbox(ctx.role, box, ctx.userId) &&
    (!fixture || inert) && !row.sent_at;
  const safeFailure = status === 'failed' && (fixture || provablyNotSent(row));
  // A due row may already have been read by a dispatcher. Never retime it.
  const canManage = allowed && (safeFailure || (queued && (fixture || Date.parse(row.send_at) > Date.now())));
  const canRetry = canManage && safeFailure && box.status === 'active';
  const reason = status !== 'failed' ? undefined : fixture ? 'Simulated failure. No email was sent.' :
    !refused && !safeFailure ? 'Delivery could not be confirmed. Check Sent before trying again.' :
      notSentLines[refused ? row.error_detail!.split(' ')[1] : deliveryReasonFromDetail(row.error_detail)] ?? 'The message could not be sent.';
  return { status, canManage, canRetry, reason, outcomeUnknown: status === 'failed' && !safeFailure && !refused || undefined };
}

export type ActivityTarget = { id: string; mailboxId: string; createdAt: string; kind: 'send' | 'approval' };

export function activityTarget(input: unknown): ActivityTarget {
  if (!record(input) || Object.keys(input).length !== 4) throw new MobileError(400);
  const { id, mailboxId, createdAt, kind } = input;
  if (typeof id !== 'string' || !uuid.test(id) || typeof mailboxId !== 'string' || !uuid.test(mailboxId) ||
      typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(createdAt) || !Number.isFinite(Date.parse(createdAt)) ||
      (kind !== 'send' && kind !== 'approval')) throw new MobileError(400);
  return { id, mailboxId, createdAt, kind };
}

export async function readActivity(ctx: MobileContext, boxes: Box[], target?: ActivityTarget, askers?: Askers, contents = false) {
  boxes = boxes.filter(box => {
    const access = approvalAccess(ctx.role, ctx.userId, box, null, ctx.inboxIds.includes(box.id));
    return ctx.inboxIds.includes(box.id) && !access.hidden && !access.redacted;
  });
  if (!boxes.length) return [];
  const ids = boxes.map(b => b.id);
  const approvals = () => ctx.db.from('send_approvals').select(decisions)
    .eq('workspace_id', ctx.workspaceId).in('inbox_id', ids);
  const sends = () => ctx.db.from('scheduled_sends').select('workspace_id,id,inbox_id,created_at,updated_at,status,payload,payload_encrypted,created_by,send_at,sent_at,retry_after,error_detail')
    .eq('workspace_id', ctx.workspaceId).in('inbox_id', ids);
  const [recent, lapsed, history, active] = await Promise.all([
    // As many as one batch decides: the send of each is found through its approval below.
    approvals().in('status', ['approved', 'rejected', 'expired', 'cancelled'])
      .order('decided_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(BATCH_MAX),
    // Retired up to two days after the deadline. Undated until then, so on its own:
    // sorted with the rest it would fall behind 40 decisions, while it can be renewed.
    // By this server's clock, as Attention is, and a little ahead: one that runs out
    // while this is read is then in this answer. The status below decides.
    approvals().eq('status', 'pending').lte('expires_at', new Date(Date.now() + 5000).toISOString())
      .order('expires_at', { ascending: false }).limit(40),
    sends().in('status', ['sent', 'cancelled']).order('updated_at', { ascending: false }).limit(40),
    sends().in('status', ['pending', 'sending', 'error']).order('updated_at', { ascending: false }).limit(100),
  ]);
  if (recent.error || lapsed.error || history.error || active.error) throw new MobileError(503);
  const rows = new Map([...history.data, ...active.data].map(s => [s.id, s]));
  const decisionsById = new Map([...lapsed.data, ...recent.data].map(a => [a.id, a]));
  // An explicit receipt can be older than both history windows. A target
  // can narrow a lookup, never expand access or supply display data.
  if (target && ids.includes(target.mailboxId)) {
    if (target.kind === 'approval' && !decisionsById.has(target.id)) {
      const exact = await approvals().eq('id', target.id).eq('inbox_id', target.mailboxId)
        .eq('created_at', target.createdAt).maybeSingle();
      if (exact.error) throw new MobileError(503);
      if (exact.data?.created_at === target.createdAt && exact.data.inbox_id === target.mailboxId)
        decisionsById.set(target.id, exact.data);
    } else if (target.kind === 'send' && !rows.has(target.id)) {
      const exact = await sends().eq('id', target.id).eq('inbox_id', target.mailboxId)
        .eq('created_at', target.createdAt).maybeSingle();
      if (exact.error) throw new MobileError(503);
      if (exact.data?.created_at === target.createdAt && exact.data.inbox_id === target.mailboxId)
        rows.set(target.id, exact.data);
    }
  }
  // Use the dispatcher's explicit marker, even if this job is no longer
  // among the most recent results. No matching by subject or timestamp.
  const approved = [...decisionsById.values()].filter(a => a.status === 'approved').map(a => a.id);
  if (approved.length) {
    const jobs = await (ctx.fixture ? sends().in('id', approved)
      : sends().eq('payload_encrypted', false).in('payload->>approval_id', approved));
    if (jobs.error) throw new MobileError(503);
    for (const job of jobs.data) {
      const decision = decisionsById.get(linked(ctx, job) ?? '');
      if (decision && decision.inbox_id === job.inbox_id && job.workspace_id === ctx.workspaceId)
        rows.set(job.id, job);
    }
  }
  const missing = [...rows.values()].map(s => linked(ctx, s)).filter((id): id is string => !!id && !decisionsById.has(id));
  if (missing.length) {
    const extra = await approvals().in('id', missing).eq('status', 'approved');
    if (extra.error) throw new MobileError(503);
    extra.data.forEach(a => decisionsById.set(a.id, a));
  }
  const actorIds = [...new Set([...decisionsById.values()].map(a => a.decided_by)
    .concat([...rows.values()].map(r => r.created_by)).filter((id): id is string => !!id && id !== ctx.userId))];
  const actors = new Map([[ctx.userId, 'You']]);
  if (actorIds.length) {
    const members = await ctx.db.from('workspace_members').select('user_id')
      .eq('workspace_id', ctx.workspaceId).in('user_id', actorIds);
    if (members.error) throw new MobileError(503);
    if (members.data.length) {
      const profiles = await ctx.db.from('users').select('id,display_name')
        .in('id', members.data.map(m => m.user_id)).is('deleted_at', null);
      if (profiles.error) throw new MobileError(503);
      for (const user of profiles.data) actors.set(user.id, line(user.display_name) || 'Workspace member');
    }
  }
  for (const row of decisionsById.values()) askers?.set(row.id, row);
  const { offered, renewed } = await renewals(ctx, boxes, [...decisionsById.values()]);
  const decisionsList = [...decisionsById.values()].flatMap(a => {
    const expired = a.status === 'expired' || (a.status === 'pending' && a.expires_at && Date.parse(a.expires_at) <= Date.now());
    if (!a.inbox_id || !ids.includes(a.inbox_id) || (!expired && !['approved','rejected','cancelled'].includes(a.status))) return [];
    return [{ id: a.id, mailboxId: a.inbox_id, kind: 'approval', status: expired ? 'expired' : a.status,
      // Disconnecting an inbox closes its requests early, so the deadline can be in the future.
      createdAt: a.created_at, updatedAt: a.decided_at ?? (expired ? a.expires_at : null) ?? a.created_at,
      version: String(a.revision), actor: !expired && a.decided_by ? actors.get(a.decided_by) : undefined,
      sendAt: a.send_at ?? undefined, renewedAs: renewed.get(a.id), ...details(ctx, contents, a, undefined, offered.has(a.id)) }];
  });
  const deliveries = [...rows.values()].flatMap(row => {
    const box = boxes.find(b => b.id === row.inbox_id);
    if (!box || row.workspace_id !== ctx.workspaceId) return [];
    const a = decisionsById.get(linked(ctx, row) ?? '');
    const approval = a?.inbox_id === row.inbox_id && a.status === 'approved' ? a : undefined;
    // A due send that a limit or a pause holds back goes out at a later time than its own.
    const now = Date.now();
    const held = row.status === 'pending' && Date.parse(row.send_at) <= now && Date.parse(row.retry_after ?? '') > now;
    return [{ id: row.id, mailboxId: row.inbox_id, kind: 'send', createdAt: row.created_at,
      approvalId: approval?.id, approvalCreatedAt: approval?.created_at,
      updatedAt: row.sent_at ?? row.updated_at, version: row.updated_at, sendAt: phoneSend(row) ? undefined : held ? row.retry_after! : row.send_at,
      // Every build reads `actor` as who scheduled it.
      [phoneSend(row) ? 'sentBy' : 'actor']: actors.get(approval?.decided_by ?? row.created_by ?? ''), ...sendState(ctx, box, row),
      ...details(ctx, contents, approval, row) }];
  });
  return [...decisionsList, ...deliveries].sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

/**
 * One file of an entry, for whoever sees that entry, for as long as what the send
 * was about is kept. Read the way the list is, so that the same rules decide.
 */
export async function activityFile(ctx: MobileContext, input: Record<string, unknown>) {
  const { position, name, ...key } = input;
  const wanted = fileRef({ position, name });
  const target = activityTarget(key);
  const { data: box, error } = await ctx.db.from('inboxes').select('id,status,visibility,owner_user_id')
    .eq('workspace_id', ctx.workspaceId).eq('id', target.mailboxId).is('parked_at', null).is('deleted_at', null).maybeSingle();
  if (error) throw new MobileError(503);
  const entries = box ? await readActivity(ctx, [box], target, undefined, true) : [];
  const file = entries.find(entry => entry.id === target.id && entry.kind === target.kind && entry.createdAt === target.createdAt)
    ?.contents?.[wanted.position];
  if (file?.name !== wanted.name || !file.base64) throw new MobileError(404);
  return { name: file.name, mime: file.mime, base64: file.base64 };
}

// Put an expired request back up for approval. Nothing is sent, and the phone
// names only the request it shows and, when its time has passed, a new time.
async function renew(ctx: MobileContext, input: Record<string, unknown>) {
  const { action: _action, version, sendAt, ...key } = input;
  const { id, mailboxId, createdAt } = activityTarget({ ...key, kind: 'approval' });
  if (typeof version !== 'string' || !/^[1-9]\d{0,8}$/.test(version) || ('sendAt' in input && typeof sendAt !== 'string')) throw new MobileError(400);
  if (!ctx.inboxIds.includes(mailboxId)) throw new MobileError(403);
  const { data: row, error } = await ctx.db.from('send_approvals')
    .select('*,inboxes!inner(visibility,owner_user_id,status,provider,last_error)')
    .eq('workspace_id', ctx.workspaceId).eq('inbox_id', mailboxId).eq('id', id)
    .is('inboxes.deleted_at', null).is('inboxes.parked_at', null).maybeSingle();
  if (error) throw new MobileError(503);
  if (!row || row.created_at !== createdAt || String(row.revision) !== version) throw new MobileError(409, 'changed');
  const { inboxes: box, ...old } = row;
  if (!decides(ctx, box, old.hold_reason)) throw new MobileError(403, 'not_allowed');
  if (ctx.fixture && (old.requested_by !== ctx.userId || old.api_key_id || old.operation !== 'email_send' ||
      !record(old.payload) || Object.keys(old.payload).length)) throw new MobileError(403);
  if (connectionStatus(box) !== 'active') throw new MobileError(409, 'mailbox');
  const outcome = await renewExpired({ db: ctx.db, old, userId: ctx.userId, role: ctx.role, fixture: ctx.fixture,
    sendAt: sendAt as string | undefined });
  if (!outcome.ok) throw new MobileError(outcome.status, outcome.code);
}

export async function changeActivity(ctx: MobileContext, input: unknown) {
  if (!record(input)) throw new MobileError(400);
  if (input.action === 'renew') return renew(ctx, input);
  const { action, mailboxId, id, createdAt, version, sendAt } = input;
  if (typeof mailboxId !== 'string' || !uuid.test(mailboxId) || typeof version !== 'string' ||
      !Number.isFinite(Date.parse(version))) throw new MobileError(400);
  if (!ctx.inboxIds.includes(mailboxId)) throw new MobileError(403);
  const box = await ctx.db.from('inboxes').select('id,status,visibility,owner_user_id')
    .eq('workspace_id', ctx.workspaceId).eq('id', mailboxId).is('parked_at', null).is('deleted_at', null).maybeSingle();
  if (box.error) throw new MobileError(503);
  if (!box.data || !canManageMailbox(ctx.role, box.data, ctx.userId)) throw new MobileError(403);
  if (action === 'reconnect') {
    if (!ctx.fixture || Object.keys(input).length !== 3) throw new MobileError(403);
    const result = await ctx.db.from('inboxes').update({ status: 'active', last_error: null, updated_at: new Date().toISOString() })
      .eq('workspace_id', ctx.workspaceId).eq('id', mailboxId).eq('owner_user_id', ctx.userId)
      .eq('visibility', 'private').eq('status','error').eq('updated_at', version)
      .is('parked_at', null).is('deleted_at', null).select('id').maybeSingle();
    if (result.error || !result.data) throw new MobileError(result.error ? 503 : 409);
    return;
  }
  if (typeof id !== 'string' || !uuid.test(id) || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      !['cancel','retry','reschedule'].some(k => k === action) || Object.keys(input).length !== (action === 'reschedule' ? 6 : 5))
    throw new MobileError(400);
  const current = await ctx.db.from('scheduled_sends').select('workspace_id,id,inbox_id,created_at,updated_at,status,payload,payload_encrypted,created_by,send_at,sent_at,retry_after,error_detail').eq('workspace_id', ctx.workspaceId)
    .eq('inbox_id', mailboxId).eq('id', id).maybeSingle();
  if (current.error) throw new MobileError(503);
  const row = current.data;
  if (!row || row.created_at !== createdAt || row.updated_at !== version) throw new MobileError(409);
  const state = sendState(ctx, box.data, row);
  if (!state.canManage || (action === 'retry' && !state.canRetry) ||
      (action === 'reschedule' && state.status !== 'scheduled')) throw new MobileError(409);
  const now = new Date();
  let at = row.send_at;
  if (action === 'reschedule') {
    if (typeof sendAt !== 'string' || !Number.isFinite(Date.parse(sendAt)) ||
        new Date(sendAt).toISOString() !== sendAt || Date.parse(sendAt) < now.getTime() + 60000 ||
        Date.parse(sendAt) > now.getTime() + 365 * 86400000) throw new MobileError(400);
    at = sendAt;
  } else if (action === 'retry') at = now.toISOString();
  const patch = { updated_at: now.toISOString(), send_at: at,
    status: ctx.fixture || action === 'cancel' ? 'cancelled' : 'pending',
    error_detail: action === 'cancel' ? null : ctx.fixture ? simulated : action === 'retry' ? null : row.error_detail,
    retry_after: action === 'reschedule' ? row.retry_after : null };
  let q = ctx.db.from('scheduled_sends').update(patch).eq('id', id).eq('workspace_id', ctx.workspaceId)
    .eq('inbox_id', mailboxId).eq('created_at', createdAt).eq('updated_at', version)
    .eq('status', row.status).eq('send_at', row.send_at).is('sent_at', null);
  if (ctx.fixture) q = q.eq('created_by', ctx.userId).eq('payload_encrypted', true).eq('payload', '{}').is('retry_after', null);
  if (!ctx.fixture && action === 'reschedule') q = q.gt('send_at','now');
  const result = await q.select('id').maybeSingle();
  if (result.error || !result.data) throw new MobileError(result.error ? 503 : 409);
}
