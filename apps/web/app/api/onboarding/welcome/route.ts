import { NextResponse, type NextRequest } from 'next/server';
import { isJsonRequest } from '@/lib/http/same-origin';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import {
  WELCOME_METADATA_KEY,
  isWelcomeAction,
  withWelcomeAction,
} from '@/lib/onboarding/welcome-checklist';
import { NOT_ELIGIBLE, loadWelcomeFacts } from '@/lib/onboarding/welcome-facts';

/**
 * GET  /api/onboarding/welcome  the facts behind the "Welcome to <workspace>"
 *                               checklist (MCPE-7) for a person who joined
 *                               the active workspace by invite.
 * POST /api/onboarding/welcome  { action: 'dismiss' | 'access_seen' |
 *                               'skip_mailbox' | 'unskip_mailbox' }
 *
 * NOT FOR OWNERS. The membership row is read with the service role, filtered
 * on the active workspace AND this user, and every later query is filtered on
 * that workspace and this user. Anyone else gets `{ eligible: false }`.
 *
 * What the server knows and the page does not:
 *   aiConnected  an API key or OAuth connection this person made here (OAuth
 *                grants create an api_keys row with created_by = the person).
 *   firstCallAt  the first tool call made as this person here since they
 *                joined (activity_log.user_id is the key's creator). Polled by
 *                the checklist while it waits, so the step flips by itself.
 * Mailboxes come from the live array on the page, never from here.
 *
 * The facts are read by lib/onboarding/welcome-facts.ts, which the dashboard
 * page also calls so the card is in the first paint. State lives in the
 * person's user_metadata (lib/onboarding/welcome-checklist).
 */

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return json(NOT_ELIGIBLE);

  return json(await loadWelcomeFacts(createServiceRoleClient(), {
    userId: user.id,
    userMetadata: user.user_metadata,
    workspaceId,
  }));
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // JSON only: an HTML form on another site cannot send it without a preflight.
  if (!isJsonRequest(request)) return json({ error: 'Bad request.' }, 415);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);

  const body = await request.json().catch(() => null);
  const action = body && typeof body === 'object' ? (body as Record<string, unknown>).action : undefined;
  if (!isWelcomeAction(action)) return json({ error: 'Unknown action.' }, 400);

  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return json({ error: 'Workspace not found.' }, 404);

  const next = withWelcomeAction(user.user_metadata, workspaceId, action);
  const { error } = await supabase.auth.updateUser({ data: { [WELCOME_METADATA_KEY]: next } });
  if (error) return json({ error: 'Could not save.' }, 500);
  return json({ ok: true, flags: next[workspaceId] ?? {} });
}
