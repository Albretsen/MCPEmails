import { t } from '../i18n/index.ts';
import { isRecord, type Mailbox } from './contract.ts';
import { health } from './presentation.ts';

export type Connection = {
  state: 'reconnect_required' | 'unavailable'; canReconnect: boolean;
  held: number; scheduled: number; automations: number; stopped: number;
};

// The server only sends this for a mailbox it knows is broken. Anything
// unreadable is left out, never guessed: a missing count shows no row.
export function connectionOf(box: Pick<Mailbox, 'connection'>): Connection | undefined {
  const c = box.connection;
  if (!isRecord(c) || (c.state !== 'reconnect_required' && c.state !== 'unavailable') || typeof c.canReconnect !== 'boolean') return;
  const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
  return { state: c.state, canReconnect: c.canReconnect, held: count(c.held), scheduled: count(c.scheduled),
    automations: count(c.automations), stopped: count(c.stopped) };
}

export function mailboxHealth(box: Pick<Mailbox, 'connection' | 'status'>) {
  const connection = connectionOf(box);
  return !connection ? health(box.status) : connection.state === 'unavailable' ? t('Mailbox unavailable') : t('Reconnect needed');
}

export function onHold(c?: Connection): { title: string; detail?: string }[] {
  if (!c) return [];
  const { held, scheduled, automations, stopped } = c;
  return [
    held && { title: held === 1 ? t('{count} email to approve', { count: held }) : t('{count} emails to approve', { count: held }) },
    scheduled && { title: scheduled === 1 ? t('{count} scheduled email', { count: scheduled }) : t('{count} scheduled emails', { count: scheduled }) },
    automations && { title: automations === 1 ? t('{count} automation', { count: automations }) : t('{count} automations', { count: automations }) },
    stopped && (stopped === 1
      ? { title: t('{count} automation switched itself off', { count: stopped }), detail: t('Turn it on again in Automations after you reconnect.') }
      : { title: t('{count} automations switched themselves off', { count: stopped }), detail: t('Turn them on again in Automations after you reconnect.') }),
  ].filter(row => !!row);
}
