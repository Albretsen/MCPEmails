import { t } from '../i18n/index.ts';
import { asks, sendable } from '../settings/asking.ts';
import type { Mailbox } from '../settings/contract.ts';
import { displayedRule, health, type PreferencePage, type Store } from '../settings/presentation.ts';
import { type AssistantStatus, knownAssistants, needsAssistant } from './assistantStatus.ts';
import { displayName } from './instructions.ts';

/** How one inbox sends now, and the page that changes it. `asks` only when a rule really stops its email. */
export function sendingState(store: Store, box: Mailbox): { text: string; asks: boolean; page: PreferencePage } {
  if (box.status !== 'active') return { text: health(box.status), asks: false, page: { name: 'Mailbox', mailboxId: box.id } };
  const rule = displayedRule(store, box);
  const stops = asks(rule, store.data.chatEnabled);
  return {
    text: !stops ? t('Sends without asking') : rule === 'chat' ? t('Asks you in the chat') : t('Asks you first'),
    asks: stops, page: { name: 'Sending rule', mailboxId: box.id },
  };
}

/** The same for all of them in one row, or undefined when there is no inbox to send from. */
export function inboxSummary(store: Store): { title: string; text: string; asks: boolean; page: PreferencePage } | undefined {
  const boxes = sendable(store.data);
  if (boxes.length < 2) return boxes[0] && { title: boxes[0].email, ...sendingState(store, boxes[0]) };
  const count = boxes.filter(box => sendingState(store, box).asks).length;
  return {
    title: t('{count} inboxes', { count: boxes.length }), asks: count === boxes.length, page: { name: 'Approvals' },
    text: count === boxes.length ? t('All ask you first') : count ? t('Ask you first: {count} of {total}', { count, total: boxes.length })
      : t('All send without asking'),
  };
}

/** The assistant in one row: the one that works, not one that was connected before. */
export function assistantCheck(status?: AssistantStatus, now = new Date()) {
  // No answer yet, so nothing is claimed.
  if (!status) return { title: t('Assistants'), action: 'connect' } as const;
  const [first] = knownAssistants(status, now);
  if (!first?.state.connected) return { title: t('Connect an assistant'), text: first && displayName(first.name) + ' · ' + first.state.text, action: 'connect' } as const;
  return { title: displayName(first.name), text: first.state.text, action: 'open', name: first.name } as const;
}

/**
 * What the guide says and does about the assistant. Its row may show an answer from before (`shown`). A step is finished
 * by one from now (`status`), and only an assistant that works now is worth a first question.
 */
export function assistantStep({ status, shown }: { status?: AssistantStatus; shown?: AssistantStatus }, now = new Date()) {
  return { row: assistantCheck(shown, now), connected: !!status && !needsAssistant(status), ask: assistantCheck(status, now).action === 'open' };
}
