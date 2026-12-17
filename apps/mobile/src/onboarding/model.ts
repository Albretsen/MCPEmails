// Only navigation choices are persisted. Connection and approval status
// belong to the server, never to the buttons the user has tapped.
export const assistants = ['Claude', 'ChatGPT', 'Cursor', 'VS Code', 'Claude Code', 'Codex', 'Gemini CLI',
  'Muse', 'Windsurf', 'Zed', 'Raycast', 'Warp', 'Cline', 'JetBrains', 'API / curl', 'Other'] as const;
export type Assistant = typeof assistants[number];
// The IDs also identify clients in web onboarding and verified tool activity.
export const clientIds = {
  Claude: 'claude', ChatGPT: 'chatgpt', Cursor: 'cursor', 'VS Code': 'vscode',
  'Claude Code': 'claude_code', Codex: 'codex', 'Gemini CLI': 'gemini', Muse: 'muse',
  Windsurf: 'windsurf', Zed: 'zed', Raycast: 'raycast', Warp: 'warp', Cline: 'cline',
  JetBrains: 'jetbrains', 'API / curl': 'curl', Other: 'other',
} as const satisfies Record<Assistant, string>;

const steps = ['mailbox', 'assistant', 'approvals'] as const;
export type Step = typeof steps[number];

export type SetupState = {
  signedIn: boolean;
  step: Step;
  assistant: Assistant | null;
};

export type SetupEvent =
  | { type: 'assistant'; assistant: Assistant }
  | { type: 'next' | 'skip' };

export function initialSetup(signedIn = false): SetupState {
  return { signedIn, step: 'mailbox', assistant: null };
}

export function setupHistory(state: SetupState) {
  return steps.slice(0, steps.indexOf(state.step) + 1);
}

export function backTo(state: SetupState, step: Step): SetupState {
  return state.step !== step && setupHistory(state).includes(step) ? { ...state, step } : state;
}

export function reduceSetup(state: SetupState, event: SetupEvent): SetupState {
  if (event.type === 'assistant') {
    return state.step === 'assistant' ? { ...state, assistant: event.assistant } : state;
  }
  if (state.step === 'mailbox') return { ...state, step: 'assistant' };
  if (state.step === 'assistant' && (event.type === 'skip' || state.assistant)) {
    return { ...state, step: 'approvals', assistant: event.type === 'skip' ? null : state.assistant };
  }
  return state;
}

// The assistant picker and its guide are separate native screens. Keep the
// persisted step compatible with older clients, including an in-progress guide.
export function setupPages(state: SetupState): SetupState[] {
  const pages = [initialSetup(state.signedIn)];
  if (state.step !== 'mailbox') {
    pages.push({ ...state, step: 'assistant', assistant: null });
    if (state.assistant) pages.push({ ...state, step: 'assistant' });
    if (state.step === 'approvals') pages.push(state);
  }
  return pages;
}

export type InboxStatus = 'connected' | 'missing' | 'loading' | 'unknown' | 'error';
export function inboxStatus(snapshot: { mailboxConnected: boolean } | 'loading' | 'unknown' | 'error'): InboxStatus {
  return typeof snapshot === 'object' ? snapshot.mailboxConnected ? 'connected' : 'missing' : snapshot;
}

// Use the verified mobile snapshot. A browser returning to the foreground
// alone never means a mailbox was connected.
export function liveInboxStatus(mailboxes: readonly { status: string }[], stale: boolean, refreshing: boolean): InboxStatus {
  if (refreshing) return 'loading';
  if (stale) return 'error';
  return mailboxes.some(box => box.status === 'active') ? 'connected' : 'missing';
}

export function setupRoutes(setup: SetupState) {
  // Live setup uses the authenticated web picker. Never reopen a saved
  // native vendor guide from an older installation.
  return setupPages({ ...setup, assistant: null }).map(params => ({ name: 'Setup' as const, params }));
}
