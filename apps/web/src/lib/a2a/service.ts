import { createHash, createHmac, randomBytes } from 'node:crypto';
import { after } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { checkRateLimit } from '@/lib/rate-limit';
import type { Database } from '@/types/database.types';
import { a2aEnabled } from './gate.ts';
import { listInboxes, readSource, saveReply } from './mail.ts';
import type { Actor, Job, Message } from './types.ts';
import type { AgentOperation, AgentOutcome, AgentReceipt } from './protocol.ts';

type Grant = Database['public']['Tables']['a2a_reply_handoffs']['Row'];
const table = 'a2a_reply_handoffs';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function receipt(row: Grant): AgentReceipt {
  const state = row.state;
  if (state !== 'ready' && state !== 'working' && state !== 'completed' && state !== 'failed' &&
      state !== 'uncertain' && state !== 'canceled') throw Error('Unknown handoff state');
  return { id: row.id, state, updatedAt: row.updated_at };
}

function job(row: Grant): Job {
  const { id, state } = receipt(row);
  return {
    id, inboxId: row.inbox_id, agent: row.agent, reference: row.reference,
    state: state === 'ready' && Date.parse(row.expires_at) <= Date.now() ? 'expired' : state,
    createdAt: row.created_at, expiresAt: row.expires_at,
  };
}

export async function listJobs(actor: Actor, inboxIds: string[]): Promise<Job[]> {
  if (!inboxIds.length) return [];
  const { data, error } = await createServiceRoleClient().from(table).select('*')
    .eq('workspace_id', actor.workspaceId).eq('user_id', actor.userId).in('inbox_id', inboxIds)
    .order('created_at', { ascending: false }).limit(50);
  if (error) throw Error('Cannot read grants');
  return data.map(job);
}

export async function createGrant(actor: Actor, inboxId: string, source: Message, agent: string, reference: string | null) {
  const token = 'a2a_' + randomBytes(32).toString('hex');
  const { data, error } = await createServiceRoleClient().from(table).insert({
    workspace_id: actor.workspaceId, user_id: actor.userId, inbox_id: inboxId,
    source_id: source.id, source_hash: source.sourceHash, token_hash: digest(token), agent, reference,
  }).select('*').single();
  if (error) throw Error('Cannot issue grant');
  return { job: job(data), token };
}

export async function cancelGrant(actor: Actor, id: string): Promise<Job | null> {
  const { data, error } = await createServiceRoleClient().from(table)
    .update({ state: 'canceled', updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', actor.userId).eq('workspace_id', actor.workspaceId)
    .eq('state', 'ready').gt('expires_at', new Date().toISOString()).select('*').maybeSingle();
  if (error) throw Error('Cannot revoke grant');
  return data && job(data);
}

async function lookup(hash: string) {
  const { data, error } = await createServiceRoleClient().from(table).select('*')
    .eq('token_hash', hash).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (error) throw Error('Grant lookup failed');
  return data;
}

async function finish(actor: Actor, row: Grant, text: string): Promise<AgentOutcome> {
  let state: 'failed' | 'uncertain' | 'completed' = 'failed';
  try {
    const source = await readSource(actor, row.inbox_id, row.source_id);
    if (source.sourceHash === row.source_hash && a2aEnabled() && Date.parse(row.expires_at) > Date.now()) {
      // Any interruption from here might follow a successful provider write.
      // Never automatically retry a job, even after a timeout or process exit.
      state = 'uncertain';
      await saveReply(actor, row.inbox_id, source, text, row.id, Date.parse(row.expires_at));
      state = 'completed';
    }
  } catch {
    // Provider responses can contain mail. Only the coarse outcome is exposed.
  }
  const { data, error } = await createServiceRoleClient().from(table)
    .update({ state, updated_at: new Date().toISOString() })
    .eq('id', row.id).eq('state', 'working').eq('token_hash', row.token_hash).select('*').single();
  if (error) return { ok: false, error: 'unavailable' };
  return { ok: true, task: receipt(data) };
}

export async function runAgentOperation(token: string, op: AgentOperation): Promise<AgentOutcome> {
  const denied = { ok: false, error: 'unauthorized' } as const;
  if (!a2aEnabled() || !/^a2a_[0-9a-f]{64}$/.test(token)) return denied;
  const hash = digest(token);
  const row = await lookup(hash);
  if (!row || row.state === 'canceled') return denied;
  if (await checkRateLimit('a2a:job:' + row.id, 60, 60_000, { onError: true })) {
    return { ok: false, error: 'rate_limited' };
  }
  const actor = { userId: row.user_id, workspaceId: row.workspace_id };
  if (!(await listInboxes(actor)).some(box => box.id === row.inbox_id)) return denied;
  if (op.kind === 'list') return { ok: true, task: receipt(row) };
  if (op.kind !== 'send') {
    if (op.id !== row.id) return { ok: false, error: 'not_found' };
    if (op.kind === 'get') return row.state === 'ready'
      ? { ok: false, error: 'not_found' } : { ok: true, task: receipt(row) };
    // Revocation and redemption race on the same ready row. Never promise
    // cancellation once the provider call may have begun.
    const canceled = await cancelGrant(actor, row.id);
    if (!canceled) return { ok: false, error: 'not_cancelable' };
    return { ok: true, task: { id: row.id, state: 'canceled', updatedAt: new Date().toISOString() } };
  }
  if ((op.taskId && op.taskId !== row.id) || (op.contextId && op.contextId !== row.id) ||
      (row.state === 'ready' && (op.taskId || op.contextId))) return { ok: false, error: 'not_found' };

  // Bind one immutable text to the grant, independently of transport IDs.
  // A client may regenerate messageId on retry. No body or plaintext key at rest.
  const fingerprint = createHmac('sha256', token).update(op.text).digest('hex');
  if (row.state === 'ready') {
    const now = new Date().toISOString();
    const { data, error } = await createServiceRoleClient().from(table)
      .update({ state: 'working', request_hash: fingerprint, updated_at: now })
      .eq('id', row.id).eq('token_hash', hash).eq('state', 'ready').gt('expires_at', now)
      .select('*').maybeSingle();
    if (error) return { ok: false, error: 'unavailable' };
    if (data) {
      if (!op.returnImmediately) return finish(actor, data, op.text);
      after(async () => { await finish(actor, data, op.text).catch(() => undefined); });
      return { ok: true, task: receipt(data) };
    }
  }
  const current = row.state === 'ready' ? await lookup(hash) : row;
  if (!current || current.state === 'canceled') return denied;
  if (current.request_hash !== fingerprint) return { ok: false, error: 'conflict' };
  return { ok: true, task: receipt(current) };
}
