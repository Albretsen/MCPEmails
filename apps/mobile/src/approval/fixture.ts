import { t } from '../i18n/index.ts';
import { recipientError } from './addressUtils.ts';
import { scheduleError } from './scheduleUtils.ts';
import type { AttentionItem } from '../attention/model.ts';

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
export type Draft = ReturnType<typeof draftFor>;

export function contextFor(item: AttentionItem) {
  return item.id === 'design' ? [
    { from: 'Alex', time: t('Yesterday'), text: t('I have two cover ideas ready. When can we look at them together?') },
    { from: 'Maya Chen', time: t('18m ago'), text: t('How about Friday at 10? Sam can join us then, too.') },
  ] : [
    { from: 'Theo Martin', time: t('Yesterday'), text: t('We have both coated and uncoated stock. What quantity are you considering?') },
  ];
}

/** `unfinished`: for a draft that is only saved. Sending it checks the rest. */
export function validateDraft(draft: Draft, unfinished = false) {
  const error = recipientError(draft, unfinished) ?? scheduleError(draft.scheduled);
  if (error || unfinished) return error;
  if (!draft.title.trim()) return t('Add a subject.');
  if (!draft.summary.trim()) return t('Add a message.');
  return null;
}
