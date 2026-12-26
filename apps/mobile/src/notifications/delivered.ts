import type { AppData } from '../settings/contract.ts';

/** What a notification from this workspace can still be about: a request that waits, in exactly this version, or an
 * inbox to connect again. The phone takes the others away, wherever they were handled. */
export function stillOpen({ attention, mailboxes }: Pick<AppData, 'attention' | 'mailboxes'>): string[] {
  return [
    ...attention.filter(item => item.kind === 'approval').map(item => [item.id, item.createdAt, item.revision].join('/')),
    ...mailboxes.filter(box => box.status !== 'active').map(box => box.id),
  ];
}
