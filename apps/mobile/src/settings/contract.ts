import { validFiles, type EditAttachment, type AttachmentInfo } from '../approval/attachmentProtocol.ts';
import { validEmail } from '../approval/addressUtils.ts';

// Shared wire format. Deliberately excludes credentials and raw provider errors.
export const policies = ['off', 'chat', 'inline', 'dashboard'] as const;
export type Policy = typeof policies[number];
export type NotificationPreferences = {
  enabled: boolean;
  payloadMode: 'rich' | 'private';
  quietStart: number | null;
  quietEnd: number | null;
  quietTimezone: string | null;
};
export type Mailbox = {
  id: string; email: string; displayName?: string; provider: string; status: string;
  canEdit: boolean; policy: Policy; notifications: NotificationPreferences;
  connection?: unknown; // Only on a mailbox that can't be used. Read with connectionOf().
};
export type DraftFields = {
  subject: string; body: string; to: string[]; cc: string[]; bcc: string[]; sendAt: string | null;
};
export type ApprovalDraft = DraftFields & { editable?: boolean; attachments?: AttachmentInfo[] };
export type ApprovalEdit = DraftFields & { attachments?: EditAttachment[] };
// How to edit a message with a part that stays as it is. `body` is the person's
// own words. The signature and the quoted original are only shown.
export type HeldEdit = { body: string; signature?: string; quote?: string; files?: string[]; fixed?: string[] };
export type ApprovalChange = {
  id: string; mailboxId: string; revision: number; createdAt: string;
  keep?: true; // Made from HeldEdit: draft.body leaves out what is kept.
  action: 'edit' | 'approve' | 'reject'; draft?: ApprovalEdit;
};
/** A file in a list. `bytes` is null when nobody knows its size. */
export type ListedFile = { name: string; bytes: number | null };
export type AttentionItem = {
  draft?: ApprovalDraft; canDecide?: boolean;
  /** Every file that is sent with it, in the order of `draft.attachments` where that has them. Missing: none, or an older server. */
  files?: ListedFile[];
  // sender_failed or sender_unverified. Any other word still means check the sender.
  senderWarning?: string;
  // A forward: the original email can be read from the mailbox.
  forward?: boolean;
  // A saved draft: it can have changed in the mailbox since it was held.
  saved?: boolean;
  edit?: HeldEdit;
  /** Why this person can't edit it. approval/noEdit.ts has the words, and says nothing for one it doesn't know. */
  noEdit?: string;
  /** It has formatting, and the app can ask how it looks (message/formatted.ts). `draft.body` has the same words. */
  formatted?: boolean;
  // Finished lines about what is sent that the draft has no field for.
  notes?: string[];
  /** When the request stops waiting. Missing: it doesn't expire, or an older server. */
  expiresAt?: string;
  /** Who asks: the connected assistant, or the automation. Never a name out of the email. */
  assistant?: string;
  id: string; mailboxId: string; kind: 'approval' | 'failed' | 'disconnected';
  subject: string; createdAt: string; recipients: string[]; revision: number;
};
export type ActivityEntry = {
  id: string; mailboxId: string; kind: 'approval' | 'send'; approvalId?: string;
  status: 'approved' | 'sent' | 'scheduled' | 'rejected' | 'expired' | 'failed' | 'cancelled' | 'sending';
  createdAt: string; updatedAt: string; version: string; subject: string; recipients: string[];
  actor?: string;
  /** Who asked for the approval, as on an attention item. A send has it from its request. */
  assistant?: string;
  /** The person who sent it straight from Drafts. */
  sentBy?: string; body?: string; cc?: string[]; bcc?: string[]; sendAt?: string;
  reason?: string; canManage?: boolean; canRetry?: boolean; attachmentNames?: string[];
  /** In the order of `attachmentNames`. `open`: the file itself can be read too. */
  files?: (ListedFile & { open?: boolean })[];
  // An expired request that can be put back up for approval, and the request that then replaced it.
  canRenew?: boolean; renewedAs?: string;
  /** With `failed`: it may have been sent. Read with `unconfirmed`. */
  outcomeUnknown?: unknown;
};
export type ActivityCommand = {
  action: 'reschedule' | 'cancel' | 'retry' | 'renew'; id: string; mailboxId: string;
  createdAt: string; version: string; sendAt?: string;
};
export type RecoveryCommand = ActivityCommand | { action: 'reconnect'; mailboxId: string; version: string };
export type AppData = {
  activity?: ActivityEntry[];
  user: { id: string; email: string; displayName?: string };
  workspaceName?: string;
  workspaceId: string;
  workspaces?: unknown; // What this person can switch to. Read with workspaceOptions.
  mailboxes: Mailbox[];
  attention: AttentionItem[];
  sendingRuleV2?: unknown; // Optional workspace presentation gates. Validate before use.
  chatEnabled: boolean;
  canWrite: boolean;
  canManageInboxes?: boolean;
  noDelivery?: boolean;
  recipientDomain?: string;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
export function isPolicy(value: unknown): value is Policy {
  return policies.some(mode => mode === value);
}
function minutes(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1440;
}
export function validPreferences(p: unknown): p is NotificationPreferences {
  if (!isRecord(p) || Object.keys(p).length !== 5 || typeof p.enabled !== 'boolean' ||
      (p.payloadMode !== 'private' && p.payloadMode !== 'rich')) return false;
  const { quietStart, quietEnd, quietTimezone } = p;
  if (quietStart === null && quietEnd === null && quietTimezone === null) return true;
  if (!minutes(quietStart) || !minutes(quietEnd) || typeof quietTimezone !== 'string' ||
      !/^[a-zA-Z0-9_+./-]{1,64}$/.test(quietTimezone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: quietTimezone });
    return true;
  } catch { return false; }
}

const line = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 1000 && !/[\x00-\x1F\x7F]/.test(v);
function timestamp(value: unknown): value is string {
  return line(value) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function validDraft(d: unknown, edit: boolean) {
  if (!isRecord(d)) return false;
  const optional = Number('attachments' in d) + Number('editable' in d);
  if (('editable' in d && (edit || typeof d.editable !== 'boolean')) ||
      ('attachments' in d && !validFiles(d.attachments, edit)) || Object.keys(d).length !== 6 + optional || !line(d.subject) ||
      typeof d.body !== 'string' || !d.body.trim() || d.body.length > 20000 || d.body.includes('\0') ||
      !(d.sendAt === null || timestamp(d.sendAt))) return false;
  const lists = [d.to, d.cc, d.bcc];
  if (!Array.isArray(d.to) || !d.to.length || !lists.every(Array.isArray)) return false;
  const all = lists.flat();
  return all.length <= 50 && all.every(a => line(a) && validEmail(a));
}

export function isApprovalDraft(d: unknown): d is ApprovalDraft {
  return validDraft(d, false);
}

export function isApprovalChange(c: unknown): c is ApprovalChange {
  if (!isRecord(c) || !isId(c.id) || !isId(c.mailboxId) || !timestamp(c.createdAt) ||
      typeof c.revision !== 'number' || !Number.isSafeInteger(c.revision) || c.revision < 0) return false;
  return c.action === 'edit'
    ? Object.keys(c).length === ('keep' in c ? 7 : 6) && (!('keep' in c) || c.keep === true) && validDraft(c.draft, true)
    : Object.keys(c).length === 5 && (c.action === 'approve' || c.action === 'reject');
}

function validMailbox(m: unknown): m is Mailbox {
  return isRecord(m) && isId(m.id) && line(m.email) && (!m.displayName || line(m.displayName)) && line(m.provider) && line(m.status) &&
    typeof m.canEdit === 'boolean' && isPolicy(m.policy) && validPreferences(m.notifications);
}
const listed = (files: unknown) => files === undefined || (Array.isArray(files) && files.every(f => isRecord(f) && line(f.name) &&
  (f.bytes === null || (typeof f.bytes === 'number' && f.bytes >= 0)) && (f.open === undefined || typeof f.open === 'boolean')));
function validHeld(e: unknown) {
  return isRecord(e) && typeof e.body === 'string' && [e.signature, e.quote].every(v => v === undefined || typeof v === 'string') &&
    [e.files, e.fixed].every(v => v === undefined || (Array.isArray(v) && v.every(line)));
}
function validItem(item: unknown): item is AttentionItem {
  return isRecord(item) && isId(item.id) && isId(item.mailboxId) &&
    (item.kind === 'approval' || item.kind === 'failed' || item.kind === 'disconnected') &&
    line(item.subject) && line(item.createdAt) && Number.isFinite(Date.parse(item.createdAt)) &&
    Array.isArray(item.recipients) && item.recipients.every(line) &&
    (item.canDecide === undefined || typeof item.canDecide === 'boolean') &&
    (item.notes === undefined || (Array.isArray(item.notes) && item.notes.every(note => typeof note === 'string'))) &&
    listed(item.files) &&
    (item.senderWarning === undefined || line(item.senderWarning)) &&
    (item.expiresAt === undefined || timestamp(item.expiresAt)) &&
    (item.assistant === undefined || line(item.assistant)) &&
    (item.edit === undefined || (!!item.draft && validHeld(item.edit))) &&
    (item.noEdit === undefined || line(item.noEdit)) &&
    (item.formatted === undefined || typeof item.formatted === 'boolean') &&
    (item.forward === undefined || typeof item.forward === 'boolean') &&
    (item.saved === undefined || typeof item.saved === 'boolean') &&
    (item.draft === undefined || (item.kind === 'approval' && isApprovalDraft(item.draft) &&
      item.draft.subject === item.subject && JSON.stringify(item.draft.to) === JSON.stringify(item.recipients))) &&
    typeof item.revision === 'number' && Number.isSafeInteger(item.revision) && item.revision >= 0;
}
function validEntry(row: unknown): row is ActivityEntry {
  if (!isRecord(row) || !isId(row.id) || !isId(row.mailboxId) || !line(row.version) ||
      !timestamp(row.createdAt) || !timestamp(row.updatedAt) || !line(row.subject) ||
      !line(row.status) || !['approved', 'sent', 'scheduled', 'rejected', 'expired', 'failed', 'cancelled', 'sending'].includes(row.status) ||
      (row.kind !== 'send' && row.kind !== 'approval') || (row.approvalId !== undefined && !isId(row.approvalId))) return false;
  const lines = (v: unknown) => Array.isArray(v) && v.every(line);
  return lines(row.recipients) && [row.cc, row.bcc, row.attachmentNames].every(v => v === undefined || lines(v)) && listed(row.files) &&
    [row.actor, row.assistant, row.sentBy, row.reason].every(v => v === undefined || line(v)) &&
    [row.canManage, row.canRetry, row.canRenew].every(v => v === undefined || typeof v === 'boolean') &&
    (row.renewedAs === undefined || isId(row.renewedAs)) &&
    (row.sendAt === undefined || timestamp(row.sendAt)) &&
    (row.body === undefined || (typeof row.body === 'string' && row.body.length <= 20000 && !row.body.includes('\0')));
}

export function isAppData(d: unknown): d is AppData {
  if (!isRecord(d) || !isRecord(d.user) || !isId(d.user.id) || !line(d.user.email) || !isId(d.workspaceId) ||
      (d.user.displayName !== undefined && !line(d.user.displayName)) || (d.workspaceName !== undefined && !line(d.workspaceName)) ||
      (d.canManageInboxes !== undefined && typeof d.canManageInboxes !== 'boolean') ||
      typeof d.chatEnabled !== 'boolean' || typeof d.canWrite !== 'boolean' ||
      !Array.isArray(d.mailboxes) || !d.mailboxes.every(validMailbox) ||
      !Array.isArray(d.attention) || !d.attention.every(validItem)) return false;
  if (d.recipientDomain !== undefined && !line(d.recipientDomain)) return false;
  if ((d.noDelivery !== undefined || d.attention.some(item => item.draft)) && typeof d.noDelivery !== 'boolean') return false;
  const ids = new Set(d.mailboxes.map(m => m.id));
  if (d.activity !== undefined && (!Array.isArray(d.activity) || !d.activity.every(validEntry) ||
      !d.activity.every(entry => ids.has(entry.mailboxId)) ||
      new Set(d.activity.map(entry => entry.kind + entry.id)).size !== d.activity.length)) return false;
  return ids.size === d.mailboxes.length && d.attention.every(item => ids.has(item.mailboxId)) &&
    new Set(d.attention.map(item => item.id)).size === d.attention.length;
}
