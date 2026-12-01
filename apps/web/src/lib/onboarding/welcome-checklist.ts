/**
 * "Welcome to <workspace>": the checklist a person sees after accepting an
 * invite (MCPE-7). Three steps, so a new member gets from the invite email to
 * their AI using the right mailboxes without asking anyone:
 *
 *   access   what is shared with them (company mailboxes, at their access).
 *            Done once they say "Got it".
 *   mailbox  connect their own mailbox, Just for me or For the workspace.
 *            Done once they own a mailbox in the workspace, or skipped
 *            ("I only need the shared mailboxes"). Not shown to a viewer:
 *            the connect routes refuse viewers.
 *   ai       connect Claude or ChatGPT and see the first call land. Done once
 *            activity_log holds a call made as this person in this workspace
 *            (the MCP server writes the key creator into activity_log.user_id).
 *
 * WHO. A member, admin or viewer of the active workspace who is not its owner
 * and joined it in the last WELCOME_WINDOW_DAYS days, until they dismiss it
 * or finish every step.
 *
 * STATE lives in the person's auth user_metadata, one small entry per
 * workspace, like the first-week checklist's dismissal: server-side, the same
 * on every device, and no schema change for a card that lives a few weeks.
 */

export const WELCOME_WINDOW_DAYS = 30;

/** user_metadata key: { [workspaceId]: WelcomeFlags }. */
export const WELCOME_METADATA_KEY = 'welcome_checklist';

/** Keep the map short: it rides in the session token. */
const MAX_WORKSPACES = 20;

export interface WelcomeFlags {
  dismissed?: boolean;
  accessSeen?: boolean;
  mailboxSkipped?: boolean;
}

export const WELCOME_ACTIONS = ['dismiss', 'access_seen', 'skip_mailbox', 'unskip_mailbox'] as const;
export type WelcomeAction = (typeof WELCOME_ACTIONS)[number];

export function isWelcomeAction(value: unknown): value is WelcomeAction {
  return typeof value === 'string' && (WELCOME_ACTIONS as readonly string[]).includes(value);
}

function welcomeMap(metadata: unknown): Record<string, WelcomeFlags> {
  if (!metadata || typeof metadata !== 'object') return {};
  const raw = (metadata as Record<string, unknown>)[WELCOME_METADATA_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, WelcomeFlags> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const v = value as Record<string, unknown>;
    const flags: WelcomeFlags = {};
    if (v.dismissed === true) flags.dismissed = true;
    if (v.accessSeen === true) flags.accessSeen = true;
    if (v.mailboxSkipped === true) flags.mailboxSkipped = true;
    out[id] = flags;
  }
  return out;
}

/** The saved flags for one workspace; empty when none. */
export function welcomeFlags(metadata: unknown, workspaceId: string): WelcomeFlags {
  return welcomeMap(metadata)[workspaceId] ?? {};
}

/**
 * The whole map after applying `action` for `workspaceId`. The workspace just
 * touched moves to the end, and only the newest MAX_WORKSPACES are kept.
 */
export function withWelcomeAction(
  metadata: unknown,
  workspaceId: string,
  action: WelcomeAction,
): Record<string, WelcomeFlags> {
  const map = welcomeMap(metadata);
  const flags: WelcomeFlags = { ...(map[workspaceId] ?? {}) };
  if (action === 'dismiss') flags.dismissed = true;
  if (action === 'access_seen') flags.accessSeen = true;
  if (action === 'skip_mailbox') flags.mailboxSkipped = true;
  if (action === 'unskip_mailbox') delete flags.mailboxSkipped;
  delete map[workspaceId];
  map[workspaceId] = flags;
  const entries = Object.entries(map).slice(-MAX_WORKSPACES);
  return Object.fromEntries(entries);
}

/** Does this person get the checklist in this workspace at all? */
export function welcomeEligible(input: {
  role: string | null | undefined;
  isOwner: boolean;
  joinedAt: string | null | undefined;
  dismissed: boolean;
  now?: number;
}): boolean {
  if (input.isOwner || !input.role || input.role === 'owner') return false;
  if (input.dismissed) return false;
  const joined = Date.parse(input.joinedAt ?? '');
  if (!Number.isFinite(joined)) return false;
  const now = input.now ?? Date.now();
  return now - joined <= WELCOME_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

export type WelcomeStepId = 'access' | 'mailbox' | 'ai';
export type MailboxState = 'todo' | 'done' | 'skipped';
export type AiState = 'connect' | 'waiting' | 'done';

export interface WelcomeStep {
  id: WelcomeStepId;
  done: boolean;
  state?: MailboxState | AiState;
}

/** The steps, in order, with done states. A viewer has no mailbox step. */
export function welcomeSteps(input: {
  flags: WelcomeFlags;
  role: string | null | undefined;
  ownInboxCount: number;
  aiConnected: boolean;
  firstCallAt: string | null | undefined;
}): { steps: WelcomeStep[]; doneCount: number; allDone: boolean } {
  const steps: WelcomeStep[] = [{ id: 'access', done: input.flags.accessSeen === true }];
  if (input.role !== 'viewer') {
    const state: MailboxState = input.ownInboxCount > 0 ? 'done' : input.flags.mailboxSkipped ? 'skipped' : 'todo';
    steps.push({ id: 'mailbox', done: state !== 'todo', state });
  }
  const ai: AiState = input.firstCallAt ? 'done' : input.aiConnected ? 'waiting' : 'connect';
  steps.push({ id: 'ai', done: ai === 'done', state: ai });
  const doneCount = steps.filter((s) => s.done).length;
  return { steps, doneCount, allDone: doneCount === steps.length };
}

/**
 * Whether the card shows when the page loads, from the facts the server read
 * for the page (lib/onboarding/welcome-facts.ts) and the mailboxes the page
 * holds. The dashboard decides this before the first paint, so the card and
 * the getting-started guide it replaces never swap places after load. Not
 * eligible, another workspace, or every step already done: false.
 */
export function welcomeShowsAtLoad(
  facts: {
    eligible?: boolean;
    workspaceId?: string;
    role?: string | null;
    flags?: WelcomeFlags | null;
    aiConnected?: boolean;
    firstCallAt?: string | null;
  } | null | undefined,
  input: { workspaceId: string; ownInboxCount: number },
): boolean {
  if (!facts || facts.eligible !== true || facts.workspaceId !== input.workspaceId) return false;
  const { allDone } = welcomeSteps({
    flags: facts.flags ?? {},
    role: facts.role,
    ownInboxCount: input.ownInboxCount,
    aiConnected: facts.aiConnected === true,
    firstCallAt: facts.firstCallAt ?? null,
  });
  return !allDone;
}

/**
 * Which "Just for me / For the workspace" choice is still to be applied after
 * a connect. The choice is saved before the connect modal opens (an OAuth
 * connect leaves the page), with the ids of the mailboxes this person already
 * owned. Returns the ids of mailboxes they own now, did not own then, and that
 * are still private: those get the company choice applied.
 */
export function inboxesAwaitingCompanyChoice(
  pending: { choice: string; before: string[] } | null | undefined,
  ownInboxes: ReadonlyArray<{ id: string; visibility?: string | null }>,
): string[] {
  if (!pending || pending.choice !== 'company' || !Array.isArray(pending.before)) return [];
  const before = new Set(pending.before);
  return ownInboxes.filter((i) => !before.has(i.id) && i.visibility === 'private').map((i) => i.id);
}
