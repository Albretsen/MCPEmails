// A link may highlight one control. Never persist a decision, receipt or grant.
const storageKey = 'gmail-agent-task';
const ttl = 15 * 60_000;
const requestTtl = 10 * 60_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const tasks = {
  threads: 'Check threads',
  labels: 'Count labels',
  search: 'Check draft',
  create: 'Review draft',
} as const;
type Task = keyof typeof tasks;
export type ReadRequest = { task: Exclude<Task, 'create'>; request: string; expiresAt: number };
export type Highlight = ReadRequest | { task: Task; expiresAt: number; request?: undefined };

function parse(task: unknown, request: unknown, expiresAt: number, now: number): Highlight | null {
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) return null;
  if (task !== 'threads' && task !== 'labels' && task !== 'search' && task !== 'create') return null;
  if (request === undefined) return expiresAt <= now + ttl ? { task, expiresAt } : null;
  if (task === 'create' || typeof request !== 'string' || !uuid.test(request) || expiresAt > now + requestTtl) return null;
  return { task, request, expiresAt };
}

export function forgetTask() {
  try { window.sessionStorage.removeItem(storageKey); } catch { /* Storage disabled. */ }
}

export function requestedTask(): Highlight | null {
  const url = new URL(window.location.href);
  const values = url.searchParams.getAll('task');
  const now = Date.now();
  if (values.length || url.hash.startsWith('#request') || url.searchParams.has('request')) {
    const fragment = url.hash;
    const queryRequest = url.searchParams.has('request');
    url.hash = '';
    url.searchParams.delete('task');
    url.searchParams.delete('request');
    window.history.replaceState(window.history.state, '', url);
    forgetTask();
    if (values.length !== 1 || queryRequest || (fragment && !fragment.startsWith('#request='))) return null;
    const request = fragment ? fragment.slice('#request='.length) : undefined;
    const hint = parse(values[0], request, now + (fragment ? requestTtl : ttl), now);
    if (!hint) return null;
    try { window.sessionStorage.setItem(storageKey, JSON.stringify(hint)); } catch { /* Page only. */ }
    return hint;
  }
  try {
    const hint = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null');
    const restored = parse(hint?.task, hint?.request, hint?.expiresAt, now);
    if (restored) return restored;
  } catch { /* Ignore corrupt or unavailable storage. */ }
  forgetTask();
  return null;
}
