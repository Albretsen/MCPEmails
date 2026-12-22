import { t } from '../i18n/index.ts';
import type { Draft } from './fixture.ts';
import { formatSchedule } from './scheduleUtils.ts';

// The last thing read before a send. Name everyone who will receive it.
export function sendSummary(draft: Pick<Draft, 'title' | 'recipient' | 'cc' | 'bcc' | 'scheduled'>) {
  const lines = [[t('To'), draft.recipient], [t('Cc'), draft.cc], [t('Bcc'), draft.bcc]]
    .filter(([, value]) => value.trim()).map(([label, value]) => label + ' ' + value);
  if (draft.scheduled) lines.push(formatSchedule(draft.scheduled));
  return draft.title + '\n\n' + lines.join('\n');
}
