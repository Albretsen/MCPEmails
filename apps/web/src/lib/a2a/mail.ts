// The external agent never holds a mailbox credential. Each operation runs
// through the same scope, plan, audit and idempotency gates as an MCP client.
import { createHash, randomUUID } from 'node:crypto';
import { generateApiKey } from '@/lib/api-keys/generate';
import { mailEdgeFetch } from '@/lib/deploy/mail-edge';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { a2aEnabled } from './gate.ts';
import type { Actor, Inbox, Message } from './types.ts';

type Row = Record<string, unknown>;
type Tool = 'email_read' | 'draft' | 'draft_read';
type Call = (tool: Tool, args: Row) => Promise<Row>;

function object(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Mailbox operation unavailable');
}

export async function listInboxes(actor: Actor): Promise<Inbox[]> {
  check(a2aEnabled());
  const db = createServiceRoleClient();
  const owner = await db.from('workspaces').select('id').eq('id', actor.workspaceId)
    .eq('owner_id', actor.userId).is('deleted_at', null).maybeSingle();
  check(!owner.error && owner.data);

  // Use the server's mailbox policy, including explicit access overrides.
  // A handoff requires send-level access even though it cannot send.
  const levels = await db.rpc('user_inbox_levels', {
    p_workspace_id: actor.workspaceId, p_user_id: actor.userId,
  });
  check(!levels.error && levels.data);
  const allowed = levels.data.filter(item => item.access === 'send').map(item => item.inbox_id);
  if (!allowed.length) return [];
  const boxes = await db.from('inboxes').select('id,email_address,visibility,owner_user_id')
    .eq('workspace_id', actor.workspaceId).in('id', allowed).eq('status', 'active')
    .is('deleted_at', null).is('parked_at', null).order('email_address');
  check(!boxes.error && boxes.data);
  return boxes.data.filter(box => box.visibility === 'company' ||
    (box.visibility === 'private' && box.owner_user_id === actor.userId))
    .map(box => ({ id: box.id, email: box.email_address }));
}

async function withMailbox<T>(
  actor: Actor, inboxId: string, writing: boolean, perform: (call: Call, box: Inbox) => Promise<T>,
): Promise<T> {
  const box = (await listInboxes(actor)).find(item => item.id === inboxId);
  check(box);
  const db = createServiceRoleClient();
  const { rawKey, keyHash, keyPrefix } = generateApiKey();
  const id = randomUUID();
  const { error } = await db.from('api_keys').insert({
    id, name: 'A2A draft handoff ' + keyPrefix, key_hash: keyHash, key_prefix: keyPrefix,
    workspace_id: actor.workspaceId, created_by: actor.userId, inbox_ids: [box.id],
    scopes: writing ? ['read:email', 'manage:drafts'] : ['read:email'],
    expires_at: new Date(Date.now() + 90_000).toISOString(),
  });
  check(!error);
  try {
    const call: Call = async (tool, args) => {
      check(a2aEnabled() && (tool === 'email_read' || writing));
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL + '/functions/v1/mcp-server/web';
      const response = await mailEdgeFetch(url, {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25_000),
        headers: { Authorization: 'Bearer ' + rawKey, 'Content-Type': 'application/json', 'MCP-Protocol-Version': '2025-06-18' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
          params: { name: tool, arguments: { ...args, inbox_id: box.id } } }),
      });
      check(response.ok);
      const rpc: unknown = await response.json();
      check(object(rpc) && !rpc.error && object(rpc.result) && !rpc.result.isError);
      // draft_read always puts the same plain read in the first content
      // block. Its structuredContent can be an editor card instead.
      if (tool === 'draft_read') {
        const parts = rpc.result.content;
        check(Array.isArray(parts) && typeof parts[0]?.text === 'string');
        const plain: unknown = JSON.parse(parts[0].text);
        check(object(plain));
        return plain;
      }
      check(object(rpc.result.structuredContent));
      return rpc.result.structuredContent;
    };
    return await perform(call, box);
  } finally {
    // Preserve the audit trail. Expiry bounds the lifetime independently
    // should the process terminate before revocation.
    await db.from('api_keys').update({ deleted_at: new Date().toISOString() })
      .eq('id', id).eq('workspace_id', actor.workspaceId);
  }
}

function address(entry: unknown): string | null {
  const raw = object(entry) ? entry.email : entry;
  if (typeof raw !== 'string' || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(raw)) return null;
  // Only draft_read returns display-name strings. Structured email fields
  // must already be a single bare mailbox, never a list or a display name.
  const email = typeof entry === 'string' ? /^[^<>@]*<([^<>]+)>$/.exec(raw)?.[1] ?? raw : raw;
  if (email.length > 254 || email.startsWith('.') || email.includes('..') || email.includes('.@')) return null;
  return /^[^@\s<>,;:"\\()[\]]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(email)
    ? email : null;
}

function sourceMessage(box: Inbox, value: unknown): Message | null {
  if (!object(value)) return null;
  const { id, subject, rfc_message_id: rfc, date, reply_to: replyTo } = value;
  const from = object(value.from) ? address(value.from) : null;
  const recipient = replyTo === null ? from : object(replyTo) ? address(replyTo) : null;
  if (typeof id !== 'string' || !id || typeof subject !== 'string' || !from || !recipient ||
      typeof rfc !== 'string' || !rfc.trim() || value.reply_to_all != null || value.is_answered === true) return null;
  const sourceHash = createHash('sha256').update(JSON.stringify([
    box.id, box.email, id, rfc, date, subject, from, recipient,
  ])).digest('hex');
  const timestamp = typeof date === 'string' ? Date.parse(date) : NaN;
  return { id, subject, from, recipient, sourceHash,
    ...(Number.isFinite(timestamp) ? { date: new Date(timestamp).toISOString() } : {}) };
}

export function listMessages(actor: Actor, inboxId: string): Promise<Message[]> {
  return withMailbox(actor, inboxId, false, async (call, box) => {
    const page = await call('email_read', { action: 'list', folder: 'INBOX', limit: 12 });
    check(Array.isArray(page.messages));
    const ids = page.messages.filter(object).map(item => item.id).filter(id => typeof id === 'string' && id);
    if (!ids.length) return [];
    // The list alone cannot tell us the real reply destination. Request
    // headers, not bodies, and never expose the underlying tool payload.
    const rows = await call('email_read', { action: 'read_batch', message_ids: ids, body_max_chars: 0 });
    check(Array.isArray(rows.messages));
    const messages = rows.messages.map(item => sourceMessage(box, item));
    return messages.filter((m): m is Message => m !== null && ids.includes(m.id));
  });
}

async function inspectSource(call: Call, box: Inbox, messageId: string): Promise<Message> {
  const message = sourceMessage(box, await call('email_read', {
    action: 'read', message_id: messageId, body_max_chars: 0,
  }));
  check(message && message.id === messageId);
  return message;
}

export function readSource(actor: Actor, inboxId: string, messageId: string): Promise<Message> {
  return withMailbox(actor, inboxId, false, (call, box) => inspectSource(call, box, messageId));
}

function verifyDestination(to: unknown, recipient: string) {
  check(Array.isArray(to) && to.length === 1 && address(to[0]) === recipient);
}

export function saveReply(
  actor: Actor, inboxId: string, source: Message, text: string, jobId: string, expiresAt: number,
): Promise<void> {
  return withMailbox(actor, inboxId, true, async (call, box) => {
    const live = await inspectSource(call, box, source.id);
    check(live.sourceHash === source.sourceHash && live.recipient === source.recipient);
    // Authorization and the provider read can straddle the grant deadline.
    check(Date.now() < expiresAt);
    const saved = await call('draft', {
      action: 'reply', message_id: live.id, body: text, reply_all: false,
      include_signature: false, idempotency_key: 'a2a:' + jobId,
    });
    check(typeof saved.draft_id === 'string' && saved.draft_id && saved.replying_to === live.id);
    verifyDestination(saved.to, live.recipient);
    const draft = await call('draft_read', { draft_id: saved.draft_id });
    check(draft.inbox_id === box.id && draft.draft_id === saved.draft_id && draft.threaded === true);
    verifyDestination(draft.to, live.recipient);
    check(Array.isArray(draft.cc) && !draft.cc.length && Array.isArray(draft.bcc) && !draft.bcc.length &&
      draft.attachment_count === 0 && typeof draft.body_text === 'string');
    // The provider can append a quoted thread and normalize newlines.
    const written = draft.body_text.replace(/\r\n?/g, '\n').trim();
    const requested = text.replace(/\r\n?/g, '\n').trim();
    check(requested && (written === requested || written.startsWith(requested + '\n')));
  });
}
