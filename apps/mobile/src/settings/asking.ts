import { t } from '../i18n/index.ts';
import type { createPushController } from '../notifications/pushController.ts';
import type { AppData, Mailbox, Policy } from './contract.ts';
import { canSelect } from './presentation.ts';

/** "Confirm in chat" asks too, until the workspace pauses it (chatEnabled is
 * false). Then the server sends such mail straight away. */
export function asks(policy: Policy, chatEnabled: boolean) {
  return policy === 'dashboard' || policy === 'inline' || (policy === 'chat' && chatEnabled);
}

// A mailbox that isn't connected can't send. It has its own row when it needs a fix.
export const sendable = (data: AppData) => data.mailboxes.filter(box => box.status === 'active');
export const canAsk = (data: AppData, box: Mailbox) => canSelect(data, box, 'dashboard');

type PushState = ReturnType<ReturnType<typeof createPushController>['snapshot']>;
/** Under “Notify me on this phone”. Only a phone that is set up to get them says On, and nothing here says one was shown. */
export const notifyText = {
  on: t('On'), off: t('So you don’t have to check'), denied: t('Allow notifications in device settings'),
  busy: t('Updating…'), waiting: t('Waiting for notification setup'), unavailable: t('Not available on this phone'),
  error: t('Off'), retryOff: t('On'),
} satisfies Record<PushState, string>;

export type AskCardState = {
  boxes: Mailbox[];
  sending: Mailbox[];
  // The only mailbox, when its switch belongs in the card itself.
  single?: Mailbox;
  // Nothing here is this person's to change.
  locked: boolean;
};

/** What the card on Attention says, or undefined when there is no card.
 * `known`: the mailboxes there were when it was hidden on this phone. Undefined
 * until that has been read. A mailbox connected later is not among them.
 * `kept`: the switch in the card was just used, so the card stays to show it. */
export function askCard({ data, stale, ready, known, kept }: {
  data: AppData; stale: boolean; ready: boolean; known?: readonly string[]; kept: boolean;
}): AskCardState | undefined {
  if (stale || !ready || !known || data.attention.length) return;
  const boxes = sendable(data);
  const sending = boxes.filter(box => !asks(box.policy, data.chatEnabled));
  const one = boxes.length === 1 ? boxes[0] : undefined;
  const single = one && canAsk(data, one) ? one : undefined;
  if (!(kept && single) && !sending.some(box => !known.includes(mark(box.id)))) return;
  return { boxes, sending, single, locked: !sending.some(box => canAsk(data, box)) && !single };
}

// Enough of an id to tell a workspace's own mailboxes apart. Secure storage is small.
const mark = (id: string) => id.slice(0, 8);
const limit = 200;

/** Which mailboxes there were when the card was hidden, per account and
 * workspace, on this phone. Survives signing out. */
export function createAskMemory(storage: {
  digest(scope: string): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}) {
  // Also covers a phone that couldn't save it: hidden until the app restarts.
  const hidden = new Map<string, string[]>();
  const keyOf = async (scope: string) => 'mcpemails.ask-first.v1.' + await storage.digest(scope);
  return {
    /** Undefined when storage can't be read. The card then stays away. */
    async read(scope: string): Promise<string[] | undefined> {
      const now = hidden.get(scope);
      if (now) return now;
      try {
        const value = await storage.get(await keyOf(scope));
        return hidden.get(scope) ?? (value ? value.split(' ') : []);
      } catch { return undefined; }
    },
    hide(scope: string, known: readonly string[], ids: readonly string[]) {
      const next = [...new Set([...known, ...ids.map(mark)])].slice(-limit);
      hidden.set(scope, next);
      void keyOf(scope).then(key => storage.set(key, next.join(' '))).catch(() => {});
      return next;
    },
  };
}

type Change = { policy: Policy; expectedPolicy: Policy };

// The account saves one sending rule at a time and refuses a second mailbox
// meanwhile. Here the taps wait their turn, so every switch can move at once.
export function createAskWriter(
  save: (id: string, change: Change) => Promise<boolean>,
  events: { changed: () => void; saved: (id: string, policy: Policy) => void; failed: (ids: string[]) => void },
) {
  const wanted = new Map<string, { policy: Policy; seen: Policy }>();
  let running: string | undefined;
  async function drain() {
    while (!running && wanted.size) {
      const [id, want] = [...wanted][0];
      running = id;
      const ok = await save(id, { policy: want.policy, expectedPolicy: want.seen }).catch(() => false);
      running = undefined;
      if (!ok) {
        // The account is read again first. Nothing behind this one is sent.
        const lost = [...wanted.keys()];
        wanted.clear();
        events.failed(lost);
      } else {
        wanted.delete(id);
        events.saved(id, want.policy);
      }
      events.changed();
    }
  }
  return {
    active: () => !!running,
    shown: (id: string) => wanted.get(id)?.policy,
    /** `seen` is the rule the switch showed when it was tapped. */
    choose(id: string, policy: Policy, seen: Policy) {
      const want = wanted.get(id);
      if (!want) wanted.set(id, { policy, seen });
      else if (running === id) {
        want.policy = policy;
        // Joins the write under way, which ends when the last choice is saved.
        void save(id, { policy, expectedPolicy: seen }).catch(() => false);
      } else if (want.seen === policy) wanted.delete(id);
      else want.policy = policy;
      events.changed();
      void drain();
    },
  };
}
