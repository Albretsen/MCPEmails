import { t } from '../i18n/index.ts';
import type { ApprovalKey } from './allow.ts';
import { scoped, type Request, type Scope, type ScopedReply } from './scoped.ts';
import { filesConfirmed, type EditAttachment } from '../approval/attachmentProtocol.ts';
import { addresses } from '../approval/addressUtils.ts';
import type { Draft } from '../approval/fixture.ts';
import type { AppData, ApprovalDraft, ApprovalChange, AttentionItem } from './contract.ts';

export function reviewDraft(draft: ApprovalDraft, mailbox: string): Draft {
  return {
    title: draft.subject, summary: draft.body, mailbox, recipient: draft.to.join(', '),
    cc: draft.cc.join(', '), bcc: draft.bcc.join(', '), scheduled: draft.sendAt, attachments: draft.attachments?.map(file => file.name) ?? [],
  };
}

export function approvalEdit(item: AttentionItem, draft: Draft, attachments?: EditAttachment[]): ApprovalChange {
  const { id, createdAt, mailboxId, revision } = item;
  return {
    id, createdAt, mailboxId, revision, action: 'edit', ...(item.edit ? { keep: true as const } : {}),
    draft: {
      ...(attachments ? { attachments } : {}),
      subject: draft.title, body: item.edit ? draft.summary.trimEnd() : draft.summary, to: addresses(draft.recipient),
      cc: addresses(draft.cc), bcc: addresses(draft.bcc), sendAt: draft.scheduled,
    },
  };
}

/** The same request, whichever version of it. */
export function sameRequest(item: AttentionItem, change: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) {
  return item.kind === 'approval' && item.id === change.id && item.createdAt === change.createdAt &&
    item.mailboxId === change.mailboxId;
}

export function canAct(data: AppData, change: ApprovalChange) {
  return data.canWrite && data.attention.some(row => sameRequest(row, change) && row.draft && row.revision === change.revision &&
    (row.canDecide ?? data.noDelivery !== false) &&
    (change.action !== 'edit' || (change.keep ? !!row.edit : row.draft.editable ?? data.noDelivery !== false)));
}

// Validate the authoritative response before closing the editor or displaying success.
// A saved draft goes through two versions: one to claim it, one with the new text.
export function confirmed(data: AppData, change: ApprovalChange) {
  const item = data.attention.find(row => row.id === change.id);
  if (change.action !== 'edit') return !item;
  const a = item?.draft;
  const b = change.draft;
  // With a kept part the shown text is longer than the words that were sent.
  const body = change.keep && b && (item?.edit?.body === b.body || a?.body.includes(b.body)) ? b.body : a?.body;
  return !!item && sameRequest(item, change) && item.revision > change.revision &&
    !!a && !!b && filesConfirmed(a.attachments, b.attachments) && body === b.body && a.subject === b.subject && a.sendAt === b.sendAt &&
    a.to.join(',') === b.to.join(',') && a.cc.join(',') === b.cc.join(',') && a.bcc.join(',') === b.bcc.join(',');
}

/** `blocked`: the draft got another sender or left its conversation, which this request doesn't show. */
export type DraftCheck = 'same' | 'changed' | 'gone' | 'blocked';

/** Has the server compare a held saved draft with the mailbox. After `changed` the request has a new version to load. */
export async function checkDraft(request: Request, scope: Scope, { id, mailboxId, createdAt, revision }: ApprovalKey, signal: AbortSignal) {
  const { status } = await scoped<ScopedReply & { status?: unknown }>(request, scope, '/held',
    { id, mailboxId, createdAt, revision }, signal, 15000);
  return status === 'changed' || status === 'gone' || status === 'blocked' ? status : 'same';
}

/**
 * Whether text typed for `before` can be saved to `now`, a later version of the
 * request. Not when another part is kept: words could be sent twice or left out.
 */
export function sameEdit(before: AttentionItem, now: AttentionItem) {
  const kept = ({ edit }: AttentionItem) => edit && JSON.stringify([edit.signature, edit.quote, edit.files, edit.fixed]);
  return kept(before) === kept(now) && before.draft?.editable === now.draft?.editable;
}

export type Unsaved = 'changed' | 'replaced' | 'gone' | 'draft_gone' | 'locked' | 'invalid' | 'unknown';

/** Why an edit was not saved. `error` is the server's refusal, `now` the request as last read. */
export function unsaved(error: { status: number; reason?: string } | undefined, before: AttentionItem, now?: AttentionItem): Unsaved {
  if (!now) return 'gone';
  if (error?.reason === 'locked' || error?.reason === 'draft_gone') return error.reason;
  if (now.revision !== before.revision) return sameEdit(before, now) ? 'changed' : 'replaced';
  if (error?.status === 400) return 'invalid';
  if (error?.status === 403) return 'locked';
  return 'unknown';
}

export type Problem = [title: string, message: string];

/** The editor stays open after each of these, with everything the person typed. */
export function unsavedMessage(why: Unsaved): Problem {
  switch (why) {
    case 'changed': return [t('Your changes aren’t saved yet'), t('The draft changed in the meantime. Save again to use your text, or close the editor to see the latest version.')];
    case 'replaced': return [t('This draft changed'), t('Your text can’t be added to the new version. Copy it if you need it, then close the editor to see the latest version.')];
    case 'gone': return [t('This request is no longer pending'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'draft_gone': return [t('The draft is no longer in the mailbox'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'locked': return [t('This draft can’t be edited here'), t('Change it in your email app instead, then open this request again. Your text is still here if you want to copy it.')];
    case 'invalid': return [t('Check your draft'), t('Your changes weren’t accepted. Check the recipients, the message and the send time, then save again.')];
    default: return [t('Couldn’t verify your changes'), t('Your text is still here. Check your connection, then save again.')];
  }
}
