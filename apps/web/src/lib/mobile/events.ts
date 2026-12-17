import type { MobileContext } from './auth';

// Event bodies carry no record, account or mailbox identifiers. All changes
// are read through a freshly authorized snapshot. Each Node process sees its
// own commits immediately. The metadata check also covers desktop/MCP writes,
// which can originate outside this process on self-hosted staging.
type Listener = (mailboxId: string) => void;
const listeners = new Map<string, Set<Listener>>();
export function notifyMobile(workspaceId: string, mailboxId: string) {
  listeners.get(workspaceId)?.forEach(notify => notify(mailboxId));
}

export async function approvalVersion(ctx: MobileContext) {
  if (!ctx.inboxIds.length) return '';
  const [pending, history, sends, boxes] = await Promise.all([
    ctx.db.from('send_approvals')
      .select('id,revision,created_at', { count: 'exact' })
      .eq('workspace_id', ctx.workspaceId).in('inbox_id', ctx.inboxIds).eq('status', 'pending')
      .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString())
      .order('created_at', { ascending: false }).order('id'),
    ctx.db.from('send_approvals').select('id,status,revision,decided_at')
      .eq('workspace_id', ctx.workspaceId).in('inbox_id', ctx.inboxIds).neq('status', 'pending')
      .order('decided_at', { ascending: false, nullsFirst: false }).order('id').limit(40),
    ctx.db.from('scheduled_sends').select('id,status,updated_at,send_at')
      .eq('workspace_id', ctx.workspaceId).in('inbox_id', ctx.inboxIds)
      .order('updated_at', { ascending: false }).order('id').limit(140),
    ctx.db.from('inboxes').select('id,status,updated_at')
      .eq('workspace_id', ctx.workspaceId).in('id', ctx.inboxIds).order('id'),
  ]);
  if (pending.error || history.error || sends.error || boxes.error ||
      pending.count !== pending.data.length) throw new Error('Cannot refresh');
  return JSON.stringify([pending.data, history.data, sends.data, boxes.data]);
}

const encoder = new TextEncoder();
export function watchMobile(ctx: MobileContext, signal: AbortSignal,
  read = approvalVersion, interval = 850, lifetime = 45000) {
  let cancelled = false;
  let stop: () => void = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const key = ctx.workspaceId;
      const group = listeners.get(key) ?? new Set<Listener>();
      if (signal.aborted || group.size >= 16) { controller.close(); return; }
      listeners.set(key, group);
      let closed = false;
      let previous: string | undefined;
      let timer: ReturnType<typeof setTimeout>;
      let sent = 0;
      const deadline = setTimeout(() => stop(), lifetime);
      function emit(event: string) {
        if (closed) return;
        if ((controller.desiredSize ?? 0) <= 0) { stop(); return; }
        controller.enqueue(encoder.encode('data: ' + event + '\n\n'));
        sent = Date.now();
      }
      const changed = () => emit('changed');
      stop = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        clearTimeout(deadline);
        signal.removeEventListener('abort', stop);
        group.delete(onCommit);
        if (!group.size) listeners.delete(key);
        if (!cancelled) controller.close();
      };
      signal.addEventListener('abort', stop, { once: true });
      function onCommit(mailboxId: string) {
        if (ctx.inboxIds.includes(mailboxId)) changed();
      }
      group.add(onCommit);
      async function check() {
        try {
          const next = await read(ctx);
          if (closed) return;
          if (previous === undefined) emit('ready');
          else if (next !== previous) changed();
          else if (Date.now() - sent >= 10000) emit('alive');
          previous = next;
          if (!closed) timer = setTimeout(check, interval);
        } catch { stop(); }
      }
      void check();
    },
    cancel() { cancelled = true; stop(); },
  });
}
