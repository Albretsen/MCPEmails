import { mailEdgeFetch } from '../deploy/mail-edge.ts';
import { cleanOriginal, type OriginalView } from './original';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';

/** A person is waiting, and rejecting must not wait for the mailbox. */
const UPSTREAM_TIMEOUT_MS = 20_000;

/**
 * Reads a held forward's original from the mailbox. It checks no access: the
 * caller has already decided that this person may read this request.
 */
export async function fetchOriginal(approvalId: string, workspaceId: string): Promise<OriginalView> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !serviceKey) return { status: 'unavailable', reason: 'mailbox' };
  try {
    const upstream = await mailEdgeFetch(`${SUPABASE_URL}/functions/v1/mcp-server/approval-original`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
      redirect: 'error',
      body: JSON.stringify({ approval_id: approvalId, workspace_id: workspaceId }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const payload = await upstream.json().catch(() => null);
    return cleanOriginal(upstream.ok ? payload : null);
  } catch {
    // No detail in the log: the request carries a service key, and the mail is not ours to log.
    console.error('[api/approvals/original] upstream request failed');
    return { status: 'unavailable', reason: 'mailbox' };
  }
}
