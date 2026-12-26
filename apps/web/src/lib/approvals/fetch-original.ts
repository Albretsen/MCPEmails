import { mailEdgeFetch } from '../deploy/mail-edge.ts';
import { cleanOriginal, type OriginalView } from './original';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';

/** A person is waiting, and rejecting must not wait for the mailbox. */
const UPSTREAM_TIMEOUT_MS = 20_000;
/** Covers all of the download on a slow phone. */
const FILE_TIMEOUT_MS = 280_000;

/** What the edge function answers about one held send, or null. */
async function post(body: Record<string, unknown>, timeout: number): Promise<Response | null> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !serviceKey) return null;
  try {
    const upstream = await mailEdgeFetch(`${SUPABASE_URL}/functions/v1/mcp-server/approval-original`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
      redirect: 'error',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    return upstream.ok ? upstream : null;
  } catch {
    // No detail in the log: the request carries a service key, and the mail is not ours to log.
    console.error('[api/approvals/original] upstream request failed');
    return null;
  }
}

const ask = async (approvalId: string, workspaceId: string): Promise<unknown> =>
  (await post({ approval_id: approvalId, workspace_id: workspaceId }, UPSTREAM_TIMEOUT_MS))?.json().catch(() => null) ?? null;

/**
 * One file of a held forward's original, or of a saved draft that waits: its bytes,
 * or why it can't be had. The caller has decided that this person may read the request.
 */
export async function fetchOriginalFile(approvalId: string, workspaceId: string, file: { position: number; name: string }): Promise<Response | string> {
  const upstream = await post({ approval_id: approvalId, workspace_id: workspaceId, file }, FILE_TIMEOUT_MS);
  if (upstream?.headers.get('content-type') === 'application/octet-stream') return upstream;
  const answer = await upstream?.json().catch(() => null) as { reason?: unknown } | null | undefined;
  return typeof answer?.reason === 'string' ? answer.reason : 'mailbox';
}

/**
 * Reads a held forward's original from the mailbox. It checks no access: the
 * caller has already decided that this person may read this request.
 */
export async function fetchOriginal(approvalId: string, workspaceId: string): Promise<OriginalView> {
  return cleanOriginal(await ask(approvalId, workspaceId));
}

/**
 * True when the mailbox shows that a held draft was changed or removed since the
 * reviewer's copy was made. Not known is false: the dispatcher compares the draft
 * again right before it sends, and never sends another version.
 */
export async function draftIsStale(approvalId: string, workspaceId: string): Promise<boolean> {
  const answer = await ask(approvalId, workspaceId) as { status?: unknown; reason?: unknown } | null;
  return answer?.status === 'unavailable' && (answer.reason === 'draft_changed' || answer.reason === 'draft_gone');
}
