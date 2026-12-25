import { t } from '../i18n/index.ts';
import type { Draft } from './fixture.ts';
import { formatSchedule } from './scheduleUtils.ts';

// The last thing read before a send. Name everyone who will receive it.
type Sent = Pick<Draft, 'title' | 'recipient' | 'cc' | 'bcc' | 'scheduled'>;
function details(draft: Sent) {
  const lines = [[t('To'), draft.recipient], [t('Cc'), draft.cc], [t('Bcc'), draft.bcc]]
    .filter(([, value]) => value.trim()).map(([label, value]) => label + ' ' + value);
  if (draft.scheduled) lines.push(formatSchedule(draft.scheduled));
  return lines.join('\n');
}
export const sendSummary = (draft: Sent) => draft.title + '\n\n' + details(draft);

/** The same for the card in a question (ui/Question.tsx). */
export const sendCard = (draft: Sent & Pick<Draft, 'mailbox'>) => ({
  subject: draft.title, detail: t('From') + ' ' + draft.mailbox + '\n' + details(draft), icon: 'send' as const,
});
