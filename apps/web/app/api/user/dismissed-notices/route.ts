import { NextResponse, type NextRequest } from 'next/server';
import { isJsonRequest } from '@/lib/http/same-origin';
import { createClient } from '@/lib/supabase/server';
import { DISMISSED_NOTICES_KEY, isDismissKey, withDismissedNotice } from '@/lib/notices/dismissed-notices';

/**
 * POST /api/user/dismissed-notices  { keys: string[] }
 *
 * Remembers that the signed-in person dismissed dashboard notices (the
 * other-account banner, a mailbox's "also connected in another account"
 * line), in their own user_metadata, so the dismissal holds on every device
 * and after signing in again. Keys and the rule for when a notice may come
 * back: src/lib/notices/dismissed-notices.ts.
 *
 * Only ever writes the caller's own metadata, through their own session.
 */

const MAX_KEYS_PER_CALL = 20;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // JSON only: an HTML form on another site cannot send it without a preflight.
  if (!isJsonRequest(request)) return json({ error: 'Bad request.' }, 415);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);

  const body = await request.json().catch(() => null);
  const keys = body && typeof body === 'object' ? (body as Record<string, unknown>).keys : undefined;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_KEYS_PER_CALL || !keys.every(isDismissKey)) {
    return json({ error: 'Unknown notice.' }, 400);
  }

  let metadata: Record<string, unknown> = { ...(user.user_metadata ?? {}) };
  for (const key of keys) metadata = { ...metadata, [DISMISSED_NOTICES_KEY]: withDismissedNotice(metadata, key) };
  const next = metadata[DISMISSED_NOTICES_KEY] as string[];

  const { error } = await supabase.auth.updateUser({ data: { [DISMISSED_NOTICES_KEY]: next } });
  if (error) return json({ error: 'Could not save.' }, 500);
  return json({ ok: true, dismissed: next });
}
