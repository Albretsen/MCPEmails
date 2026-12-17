import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';

type Account = { user: { id: string }; workspaceId: string; supabase: SupabaseClient<Database> };

// In-process adapter for the authenticated native endpoint. Neither headers
// nor a JSON field can select this branch on the public web routes.
export class VerifiedInboxRequest extends NextRequest {
  readonly account: Account;
  constructor(url: string, account: Account, body?: Record<string, unknown>) {
    super(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    this.account = account;
  }
}

export async function inboxSession(request: NextRequest) {
  if (request instanceof VerifiedInboxRequest) return request.account;
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized', error_code: 'session_expired' }, { status: 401 });
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return NextResponse.json({ error: 'Workspace not found.', error_code: 'workspace_not_found' }, { status: 403 });
  return { user, workspaceId, supabase };
}
