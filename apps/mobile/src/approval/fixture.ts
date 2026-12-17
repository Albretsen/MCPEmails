import { recipientError } from './addressUtils.ts';
import { scheduleError } from './scheduleUtils.ts';
import type { AttentionItem } from '../attention/model.ts';

// Closed sample data. Never infer addresses or attachment contents for live mail.
export const files: Record<string, string> = {
  'Review notes.txt': 'Friday design review\n\n10:00  Compare the two cover sketches\n10:15  Choose a typeface\n10:25  Confirm the print deadline\n\nSam will bring the color samples.',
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
    { from: 'Alex', time: 'Yesterday', text: 'I have two cover ideas ready. When can we look at them together?' },
    { from: 'Maya Chen', time: '18m ago', text: 'How about Friday at 10? Sam can join us then, too.' },
  ] : [
    { from: 'Theo Martin', time: 'Yesterday', text: 'We have both coated and uncoated stock. What quantity are you considering?' },
  ];
}

export function validateDraft(draft: Draft) {
  const error = recipientError(draft) ?? scheduleError(draft.scheduled);
  if (error) return error;
  if (!draft.title.trim()) return 'Add a subject.';
  if (!draft.summary.trim()) return 'Add a message.';
  return null;
}
