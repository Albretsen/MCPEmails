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

function sameRequest(item: AttentionItem, change: ApprovalChange) {
  return item.kind === 'approval' && item.id === change.id && item.createdAt === change.createdAt &&
    item.mailboxId === change.mailboxId;
}

export function canAct(data: AppData, change: ApprovalChange) {
  return data.canWrite && data.attention.some(row => sameRequest(row, change) && row.draft && row.revision === change.revision &&
    (row.canDecide ?? data.noDelivery !== false) &&
    (change.action !== 'edit' || (change.keep ? !!row.edit : row.draft.editable ?? data.noDelivery !== false)));
}

// Validate the authoritative response before closing the editor or displaying success.
export function confirmed(data: AppData, change: ApprovalChange) {
  const item = data.attention.find(row => row.id === change.id);
  if (change.action !== 'edit') return !item;
  const a = item?.draft;
  const b = change.draft;
  // With a kept part the shown text is longer than the words that were sent.
  const body = change.keep && b && (item?.edit?.body === b.body || a?.body.includes(b.body)) ? b.body : a?.body;
  return !!item && sameRequest(item, change) && item.revision === change.revision + 1 &&
    !!a && !!b && filesConfirmed(a.attachments, b.attachments) && body === b.body && a.subject === b.subject && a.sendAt === b.sendAt &&
    a.to.join(',') === b.to.join(',') && a.cc.join(',') === b.cc.join(',') && a.bcc.join(',') === b.bcc.join(',');
}
