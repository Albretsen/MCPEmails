export type Request = <T>(path: string, options: { method: 'POST'; body: unknown; signal: AbortSignal }) => Promise<T>;
export type Scope = { userId: string; workspaceId: string };
export type ScopedReply = { user: { id: string }; workspaceId: string };

/** One request with a time limit. An answer for another account or workspace is refused. */
export async function scoped<T extends ScopedReply>(request: Request, { userId, workspaceId }: Scope, path: string,
  body: object, signal: AbortSignal, timeout = 15000) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort);
  const timer = setTimeout(abort, timeout);
  try {
    if (signal.aborted) throw Error('Cancelled');
    const reply = await request<T>(path, { method: 'POST', body: { ...body, workspaceId }, signal: controller.signal });
    if (controller.signal.aborted || reply.user.id !== userId || reply.workspaceId !== workspaceId) throw Error('Account changed');
    return reply;
  } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}
