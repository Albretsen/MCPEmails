import { mailEdgeFetch, mailEdgeHeaders } from '@/lib/deploy/mail-edge';
import { MobileError } from './auth';

/** The app waits 35 seconds for the whole change. */
const UPSTREAM_TIMEOUT_MS = 25_000;

export type DraftEdit = {
  approval_id: string; workspace_id: string; created_at: string; revision: number;
  to: string[]; cc: string[]; bcc: string[]; subject: string; text: string; html: string | null; send_at: string | null;
};

/**
 * A held saved draft lives in the mailbox. The mail server rewrites it there and
 * records what it then says on the approval, in that order. It checks no access:
 * the caller has already decided that this person may edit this request.
 */
export async function editHeldDraft(edit: DraftEdit) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new MobileError(503);
  let status: unknown;
  try {
    const upstream = await mailEdgeFetch(`${url}/functions/v1/mcp-server/approval-draft-edit`, {
      method: 'POST',
      headers: mailEdgeHeaders(serviceKey),
      redirect: 'error',
      body: JSON.stringify(edit),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const answer = await upstream.json().catch(() => null) as { status?: unknown } | null;
    status = upstream.ok ? answer?.status : undefined;
  } catch {
    // No detail in the log: the request carries a service key and somebody's mail.
    console.error('[mobile/held-draft] upstream request failed');
  }
  if (status === 'ok') return;
  if (status === 'changed') throw new MobileError(409, 'changed');
  if (status === 'unsupported') throw new MobileError(409, 'not_allowed');
  throw new MobileError(503);
}
