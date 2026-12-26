import { mailEdgeFetch } from '@/lib/deploy/mail-edge';
import { MobileError } from './auth';

/** The app waits 35 seconds for a change, and 15 for a check. */
const EDIT_TIMEOUT_MS = 25_000;
const CHECK_TIMEOUT_MS = 12_000;

type Version = { approval_id: string; workspace_id: string; created_at: string; revision: number };
export type DraftEdit = Version & {
  to: string[]; cc: string[]; bcc: string[]; subject: string; text: string; html: string | null; send_at: string | null;
};

async function ask(body: DraftEdit | Version & { check: true }, timeout: number) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new MobileError(503);
  try {
    const upstream = await mailEdgeFetch(`${url}/functions/v1/mcp-server/approval-draft-edit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
      redirect: 'error',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const answer = await upstream.json().catch(() => null) as { status?: unknown } | null;
    if (upstream.ok) return answer?.status;
  } catch {
    // No detail in the log: the request carries a service key and somebody's mail.
    console.error('[mobile/held-draft] upstream request failed');
  }
}

/**
 * A held saved draft lives in the mailbox. The mail server rewrites it there and
 * records what it then says on the approval. It checks no access: the caller has
 * already decided that this person may edit this request.
 */
export async function editHeldDraft(edit: DraftEdit) {
  const status = await ask(edit, EDIT_TIMEOUT_MS);
  if (status === 'ok') return;
  if (status === 'changed') throw new MobileError(409, 'changed');
  if (status === 'unsupported') throw new MobileError(409, 'locked');
  if (status === 'gone') throw new MobileError(409, 'draft_gone');
  throw new MobileError(503);
}

/**
 * Bring the approval up to date with the draft in the mailbox. After `changed`
 * the request has a new revision, which has to be shown before it can be approved.
 * `blocked`: the draft has another sender or conversation than it was held with.
 */
export async function checkHeldDraft(version: Version) {
  const status = await ask({ ...version, check: true }, CHECK_TIMEOUT_MS);
  if (status === 'same' || status === 'changed' || status === 'gone' || status === 'blocked') return status;
  throw new MobileError(503);
}
