import { t } from '../i18n/index.ts';
import { tomorrowAtNine } from '../approval/scheduleUtils.ts';
import { ids } from '../approval/sampleIds.ts';
import type { PreviewDecision } from '../approval/transportProtocol.ts';
import type { SessionStatus } from '../auth/session.ts';
import { askSamples, type AskSample } from '../settings/askSample.ts';

// Attention is a local, disposable demonstration. Never hydrate it from a
// real workspace or treat a preview action as an authorization decision.
export const scenarios = ['populated', 'clear', 'walkthrough', 'loading', 'offline', 'error', ...askSamples] as const;
export type Scenario = typeof scenarios[number];
/** The signed-in screens with sample requests (heldSample.ts). */
export const heldSamples = ['held', 'held-list', 'held-message', 'held-files', 'held-expiring', 'held-changing', 'held-activity', 'held-problems'] as const;
export type HeldSample = typeof heldSamples[number];
export type AttentionItem = {
  id: string;
  revision: number;
  eventId?: string;
  scheduled?: string;
  kind: 'approval' | 'failed' | 'disconnected';
  title: string;
  mailbox: string;
  assistant: 'Claude' | 'ChatGPT';
  summary: string;
  recipient: string;
  time: string;
};
export type DraftEdit = {
  title: string;
  summary: string;
  mailbox?: string;
  recipient?: string;
  cc?: string;
  bcc?: string;
  scheduled?: string | null;
  attachments?: string[];
};
export type Decision = PreviewDecision;
export type Activity = {
  id: string; title: string; mailbox: string; time: string; outcome: string;
  draft?: DraftEdit;
};
export type AttentionState = {
  scenario: Exclude<Scenario, 'walkthrough' | AskSample>;
  /** All caught up, with mailboxes that send without asking. */
  ask?: AskSample;
  generation: number;
  serial: number;
  walkthrough: boolean;
  walkthroughAssistant?: AttentionItem['assistant'];
  desktop: boolean;
  seen: string[];
  notification: number | null;
  /** What was decided on the sample computer, for the card. */
  receipt: { title: string; message: string } | null;
  items: AttentionItem[];
  recent: Activity[];
  refreshing: boolean;
};

const personal = 'alex@example.com';
const studio = 'studio@example.org';
const pending: Omit<AttentionItem, 'revision'>[] = [
  {
    id: 'design', kind: 'approval', title: t('Friday’s design review'), assistant: 'Claude',
    mailbox: personal, recipient: 'Maya Chen', time: t('2m ago'),
    summary: t('Friday at 10 works for me. I’ll bring the new sketches.'),
  },
  {
    id: 'print', kind: 'approval', title: t('Print estimate'), assistant: 'ChatGPT',
    mailbox: personal, recipient: 'Theo Martin', time: t('8m ago'),
    summary: t('Could you send a quote for 120 copies on uncoated paper?'),
  },
  {
    id: 'booking', kind: 'failed', title: t('Studio booking'), assistant: 'Claude',
    mailbox: personal, recipient: 'Lina Park', time: t('24m ago'),
    summary: t('The mail server didn’t accept this message. It hasn’t been sent.'),
  },
  {
    id: 'studio', kind: 'disconnected', title: t('Reconnect mailbox'), assistant: 'ChatGPT',
    mailbox: studio, recipient: '', time: t('1h ago'),
    summary: t('Sign in again to restore access to your studio mailbox.'),
  },
];
const history: Activity[] = [
  { id: 'proofs', title: t('Cover proofs'), mailbox: personal, time: t('32m ago'), outcome: t('Approved') },
  { id: 'samples', title: t('Paper samples'), mailbox: studio, time: t('2h ago'), outcome: t('Sent') },
  { id: 'lunch', title: t('Lunch on Tuesday'), mailbox: personal, time: t('Yesterday'), outcome: t('Rejected') },
  { id: 'invite', title: t('Open studio invitation'), mailbox: studio, time: t('Yesterday'), outcome: t('Scheduled') },
];

export function sample(scenario: Scenario, generation = 0): AttentionState {
  const ask = askSamples.find(value => value === scenario);
  return {
    ...(ask ? { ask } : {}),
    scenario: scenario === 'walkthrough' || ask ? 'clear' : scenario as AttentionState['scenario'],
    generation, serial: generation, desktop: scenario === 'clear' || scenario === 'walkthrough', walkthrough: scenario === 'walkthrough',
    seen: [], notification: null, receipt: null,
    items: scenario === 'populated' ? pending.map(item => ({
      ...item, revision: generation,
      ...(item.id === 'print' ? { scheduled: tomorrowAtNine() } : {}),
    })) : [],
    recent: history.slice(),
    refreshing: false,
  };
}

// Revisions never repeat within a navigation tree, including after a reset.
// Request identity is captured before opening an editor or device prompt.
export type Target = Pick<AttentionItem, 'id' | 'revision'>;
export function currentItem(state: AttentionState, target: Target) {
  return state.items.find(item => item.id === target.id && item.revision === target.revision);
}

export type AttentionAction =
  | { type: 'select'; scenario: Scenario; assistant?: AttentionItem['assistant'] }
  | { type: 'incoming'; generation: number; eventId?: string }
  | { type: 'dismiss'; revision: number }
  | { type: 'resolve'; target: Target }
  | { type: 'decide'; target: Target; decision: Decision; edited?: DraftEdit }
  | { type: 'undo'; item: AttentionItem; before: AttentionState }
  | { type: 'peer'; eventId: string; decision: Decision; generation: number }
  | { type: 'refresh' | 'retry' | 'ready' };

export function reduceAttention(state: AttentionState, action: AttentionAction): AttentionState {
  function restart(scenario: Scenario) {
    return { ...sample(scenario, state.serial + 1), seen: state.seen };
  }
  switch (action.type) {
    case 'select': {
      const next = restart(action.scenario);
      // During guided setup only the selected sample assistant can initiate
      // the exercise. Desktop events must not preempt it.
      return next.walkthrough && action.assistant
        ? { ...next, desktop: false, walkthroughAssistant: action.assistant } : next;
    }
    case 'incoming': {
      if (action.generation !== state.generation) return state;
      const eventId = action.eventId;
      if (eventId === undefined ? !state.walkthrough :
          !state.desktop || !ids.includes(eventId) || state.seen.includes(eventId)) return state;
      const revision = state.serial + 1;
      const item = { ...pending[0], assistant: state.walkthroughAssistant ?? pending[0].assistant, revision, eventId, time: t('Just now') };
      return {
        ...state, serial: revision, scenario: 'populated', walkthrough: false,
        seen: eventId ? [...state.seen, eventId] : state.seen,
        items: [item, ...state.items], notification: revision,
      };
    }
    case 'dismiss':
      return state.notification === action.revision ? { ...state, notification: null } : state;
    case 'undo': {
      const { item, before } = action;
      if (before.generation !== state.generation || state.items.includes(item)) return state;
      const done = state.recent.find(row => row.id === (item.eventId ?? item.id));
      return {
        ...state, scenario: 'populated', recent: state.recent.filter(row => row !== done),
        // Back where it was. What came or was handled in the meantime stays as it is.
        items: [...state.items.filter(row => !before.items.includes(row)),
          ...before.items.filter(row => row === item || state.items.includes(row))],
      };
    }
    case 'peer':
    case 'decide':
    case 'resolve': {
      const item = action.type === 'peer'
        ? state.generation === action.generation && state.items.find(row => row.eventId === action.eventId)
        : currentItem(state, action.target);
      if (!item || (item.kind === 'approval') !== (action.type !== 'resolve')) return state;
      const items = state.items.filter(row => row !== item);
      const outcome = action.type === 'resolve' ? item.kind === 'disconnected' ? t('Reconnected') : t('Resolved')
        : action.decision === 'rejected' ? t('Rejected') : action.decision === 'scheduled' ? t('Scheduled') : t('Approved');
      const edited = action.type === 'decide' && action.decision !== 'rejected' ? action.edited : undefined;
      const activity: Activity = {
        id: item.eventId ?? item.id, title: edited?.title ?? item.title,
        mailbox: edited?.mailbox ?? item.mailbox, time: t('Just now'), outcome,
        draft: edited && { ...edited, attachments: edited.attachments?.slice() },
      };
      return {
        ...state, items, scenario: items.length ? 'populated' : 'clear',
        notification: state.notification === item.revision ? null : state.notification,
        receipt: action.type === 'peer' ? { title: activity.title, message: outcome + ' ' + t('on another device') } : state.receipt,
        recent: [activity, ...state.recent],
      };
    }
    case 'refresh':
      if (state.scenario === 'offline' || state.scenario === 'error') return restart('loading');
      if (state.refreshing || state.scenario === 'loading') return state;
      return { ...state, refreshing: true };
    case 'retry':
      return restart('loading');
    case 'ready':
      if (state.scenario === 'loading') return restart('populated');
      return state.refreshing ? { ...state, refreshing: false } : state;
  }
}

export function previewScenario(url: string | null, development: boolean): Scenario | HeldSample | 'workspaces' | 'locked' | null {
  if (process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release' || !development || !url) return null;
  for (const scheme of ['com.mcpemails.staging', 'com.mcpemails.mobile.dev', 'mcpemails-dev']) {
    const root = scheme + '://preview/attention';
    if (url === root) return 'populated';
    for (const scenario of [...scenarios, ...heldSamples, 'workspaces', 'locked'] as const) if (url === root + '/' + scenario) return scenario;
  }
  return null;
}

// An external preview link must never replace a prompt or interrupt a login.
// Only 'home' is allowed to receive a signed-in account.
export function destination(status: SessionStatus, preview: boolean, development: boolean) {
  if (development && preview && (status === 'signedOut' || status === 'signedIn' ||
      status === 'locked' || status === 'offline')) return 'preview';
  if (status === 'signedIn') return 'home';
  if (status === 'signedOut' || status === 'submitting') return 'signIn';
  return 'session';
}
