import type { Memory } from '../approval/memory.ts';
import { expiry } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { approvable, eligible, otherAddresses } from './batch.ts';
import type { AppData, AttentionItem } from './contract.ts';
import { inboxAccess } from './feedState.ts';

export type Act = 'approve' | 'reject' | 'edit' | 'select' | 'open' | 'reconnect';

/** Requests first, what needs a fix after them. Always the newest first, so a request that Undo brings back is where it was. */
export function attentionGroups(items: readonly AttentionItem[]) {
  const sorted = [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? -1 : 1));
  return [
    { key: 'approval' as const, data: sorted.filter(item => item.kind === 'approval') },
    { key: 'fix' as const, data: sorted.filter(item => item.kind !== 'approval') },
  ].filter(group => group.data.length);
}

/** One of them runs out within a minute. */
export const closing = (items: readonly AttentionItem[], now = Date.now()) => items.some(({ expiresAt }) => {
  const left = expiresAt ? Date.parse(expiresAt) - now : 0;
  return left > 0 && left <= 60_000;
});

/** What a row says that its item doesn't, as of now. */
export function rowSays(item: AttentionItem, data: AppData, now = Date.now()) {
  const { draft, kind } = item;
  const named = kind === 'approval' && !!(item.recipients.length || draft?.cc?.length || draft?.bcc?.length);
  return {
    /** How many go along, also those the server only lists beside the draft. */
    files: item.files?.length ?? draft?.attachments?.length,
    /** What has to be looked at before it can be approved, in the place of the first words. */
    check: [item.senderWarning && t('Check the sender'), ...otherAddresses(item, data)].filter(Boolean).join('\n'),
    expires: item.expiresAt ? expiry(item.expiresAt, now) : undefined,
    /** Not when it is the only one, unless the row has nobody the email is for. */
    inbox: !named || data.mailboxes.length > 1 ? data.mailboxes.find(box => box.id === item.mailboxId)?.email : undefined,
    /** The email that wasn't sent. */
    about: kind === 'approval' ? undefined : data.activity?.find(entry => entry.kind === 'send' && entry.id === item.id)?.subject,
    /** At midnight the times of a row are written in another way. */
    day: new Date(now).toDateString(),
  };
}

/** What swiping a row right (`lead`) and left (`trail`) does, and what its menu offers. Nothing that this person can't do,
 * that is over, or that has to be looked at first. */
export function rowActs(item: AttentionItem, data: AppData, typed: Memory | undefined, now = Date.now()): { lead?: Act; trail?: Act; menu: Act[] } {
  if (item.kind === 'disconnected') return { menu: [inboxAccess(data) === 'restricted' ? 'open' : 'reconnect'] };
  if (!eligible({ ...data, attention: [item] }, now).length) return { menu: ['open'] };
  // With something to check about an address, text that isn't saved yet, or a send time that has passed, someone has to open it first.
  const lead = approvable([item], data, typed, now).length ? 'approve' : 'open';
  const edit = !!item.edit || (item.draft!.editable ?? data.noDelivery);
  return { lead, trail: 'reject', menu: [lead, ...(edit ? ['edit' as const] : []), 'select', 'reject'] };
}
