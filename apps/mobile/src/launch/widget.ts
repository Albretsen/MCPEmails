import { t } from '../i18n/index.ts';
import { eligible } from '../settings/batch.ts';
import type { AppData } from '../settings/contract.ts';

type Fresh = Pick<AppData, 'attention' | 'canWrite' | 'mailboxes' | 'noDelivery'>;

const instant = (value?: string) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;
// One line. A subject can hold half an emoji, and an iPhone reads nothing at all from a text with that in it.
const line = (value?: string) => [...(value ?? '').replace(/\s+/g, ' ').trim()].filter(sign => !/^[\ud800-\udfff]$/.test(sign))
  .slice(0, 120).join('');

/**
 * What the widget knows while the app is closed. Read by widget-extension/Waiting.swift and Waiting.kt.
 * `count` is the number on the app icon, and `expires` has one entry for each request in it. A notification
 * changes `count` alone, so `at` says when the rest was last true.
 *
 * What a request is about is only there when this phone may show subjects, and never for a mailbox whose
 * notifications are private. Those still count.
 */
export function widgetValue(data: Fresh, subjects: boolean, now = Date.now()) {
  const waiting = eligible(data as AppData, now);
  const open = (id: string) => data.mailboxes.find(box => box.id === id)?.notifications?.payloadMode === 'rich';
  return {
    v: 1, at: now, count: waiting.length,
    items: subjects ? waiting.filter(item => open(item.mailboxId)).slice(0, 3).map(item => ({
      id: item.id, subject: line(item.subject) || t('No subject'), to: line(item.recipients[0]),
      assistant: line(item.assistant), expiresAt: instant(item.expiresAt),
    })) : [],
    expires: waiting.map(item => instant(item.expiresAt)),
  };
}
