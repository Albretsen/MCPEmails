import type { Draft } from '../approval/fixture.ts';
import type { AttentionItem } from '../settings/contract.ts';

/** Short-lived, read-only copy. Never put message contents in a route or in persisted navigation. */
export type MailCopy = {
  subject: string; to: string; from?: string; cc?: string; bcc?: string;
  body?: string; files?: string[]; preview?: boolean;
};
export type Receipt = { id: number; items: MailCopy[]; scope?: string };
export const mailScope = (userId: string, workspaceId: string) => JSON.stringify([userId, workspaceId]);
export const copyFields = (fields: Draft): MailCopy => ({
  subject: fields.title, from: fields.mailbox, to: fields.recipient, cc: fields.cc, bcc: fields.bcc, body: fields.summary,
});
export function copyRequest(item: AttentionItem, from: string | undefined): MailCopy {
  const draft = item.draft;
  return {
    from, subject: draft?.subject ?? item.subject, to: (draft?.to ?? item.recipients).join(', '),
    cc: draft?.cc.join(', '), bcc: draft?.bcc.join(', '), body: draft?.body,
    files: (item.files ?? draft?.attachments)?.map(file => file.name),
  };
}
