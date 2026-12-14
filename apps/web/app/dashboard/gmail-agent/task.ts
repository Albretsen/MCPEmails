// A link may highlight one control. Never persist a decision, grant or user data.
const storageKey = 'gmail-agent-task';
const ttl = 15 * 60_000;
export const tasks = {
  threads: 'Check threads',
  labels: 'Count labels',
  search: 'Check draft',
  create: 'Review draft',
} as const;
type Task = keyof typeof tasks;
export type Highlight = { task: Task; expiresAt: number };

function valid(value: unknown): value is Task {
  return typeof value === 'string' && Object.hasOwn(tasks, value);
}

export function forgetTask() {
  try { window.sessionStorage.removeItem(storageKey); } catch { /* Storage disabled. */ }
}

export function requestedTask(): Highlight | null {
  const url = new URL(window.location.href);
  const values = url.searchParams.getAll('task');
  const now = Date.now();
  if (values.length) {
    // Do not let a reload restore a dismissed or expired task.
    url.searchParams.delete('task');
    window.history.replaceState(window.history.state, '', url);
    forgetTask();
    if (values.length !== 1 || !valid(values[0])) return null;
    const hint = { task: values[0], expiresAt: now + ttl };
    try { window.sessionStorage.setItem(storageKey, JSON.stringify(hint)); } catch { /* Page only. */ }
    return hint;
  }
  try {
    const hint = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null');
    if (valid(hint?.task) && Number.isSafeInteger(hint.expiresAt) &&
        now < hint.expiresAt && hint.expiresAt <= now + ttl) {
      return { task: hint.task, expiresAt: hint.expiresAt };
    }
  } catch { /* Ignore corrupt or unavailable storage. */ }
  forgetTask();
  return null;
}
