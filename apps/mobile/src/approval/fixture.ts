import { t } from '../i18n/index.ts';
import { recipientError, recipientProblem } from './addressUtils.ts';
import { scheduleError } from './scheduleUtils.ts';
import type { AttentionItem } from '../attention/model.ts';
import type { LocalFile } from './localFiles.ts';

// Closed sample data. Never infer addresses or attachment contents for live mail.
export const files: Record<string, string> = {
  'Review notes.txt': t("Friday design review\n\n10:00  Compare the two cover sketches\n10:15  Choose a typeface\n10:25  Confirm the print deadline\n\nSam will bring the color samples."),
};

export const senders = ['alex@example.com', 'studio@example.org'];

export function draftFor(item: AttentionItem) {
  const design = item.id === 'design';
  return {
    title: item.title,
    summary: item.summary,
    mailbox: item.mailbox,
    recipient: design ? 'maya@example.com' : 'theo@example.com',
    cc: design ? 'sam@example.com' : '',
    bcc: '',
    scheduled: item.scheduled ?? null,
    attachments: design ? ['Review notes.txt'] : [],
  };
}
export type Draft = ReturnType<typeof draftFor> & {
  /** While it is edited: where the attachments that were added on this phone are. */
  files?: LocalFile[] };

export function contextFor(item: AttentionItem) {
  return item.id === 'design' ? [
    { from: 'Alex', time: t('Yesterday'), text: t('I have two cover ideas ready. When can we look at them together?') },
    { from: 'Maya Chen', time: t('18m ago'), text: t('How about Friday at 10? Sam can join us then, too.') },
  ] : [
    { from: 'Theo Martin', time: t('Yesterday'), text: t('We have both coated and uncoated stock. What quantity are you considering?') },
  ];
}

/** What is wrong in a draft, shown where it is: `address` as a red chip, `reason` right under it.
 * Without a `field`, the address is looked for in To, Cc and Bcc. */
export type DraftProblem = { field?: 'recipient' | 'cc' | 'bcc' | 'scheduled' | 'title' | 'summary'; address?: string; reason: string;
  /** The email provider's own words about it. */
  said?: string };

/** The first thing that keeps a draft from being sent. `unfinished`: only saved. */
export function draftProblem(draft: Draft, unfinished = false): DraftProblem | null {
  const recipient = recipientProblem(draft, unfinished);
  if (recipient) return recipient;
  const reason = scheduleError(draft.scheduled);
  if (reason) return { field: 'scheduled', reason };
  if (unfinished) return null;
  if (!draft.title.trim()) return { field: 'title', reason: t('Add a subject.') };
  if (!draft.summary.trim()) return { field: 'summary', reason: t('Add a message.') };
  return null;
}

/** `unfinished`: for a draft that is only saved. Sending it checks the rest. */
export function validateDraft(draft: Draft, unfinished = false) {
  return recipientError(draft, unfinished) ?? draftProblem(draft, unfinished)?.reason ?? null;
}
