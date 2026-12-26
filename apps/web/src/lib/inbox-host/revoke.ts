import type { NextRequest } from 'next/server';
import { credentialHash } from '@/lib/inbox-host/config';
import { CORS, endGrant, logEvent, readBody } from '@/lib/inbox-host/grants';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { INBOX_REFRESH_PREFIX, INBOX_TOKEN_PREFIX } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/**
 * POST /oauth/revoke (RFC 7009). Either token ends the whole grant. Always
 * 200, so the answer says nothing about whether a token was valid. Holding the
 * token is the authorization, as on the main server: clients have no secret.
 *
 * A refresh token that was already rotated away still finds its grant.
 */
export async function revoke(request: NextRequest): Promise<Response> {
  const body = await readBody(request);
  const token = body?.token ?? '';
  const service = createServiceRoleClient();

  let grant: { id: string | null; user_id?: string; workspace_id: string } | null = null;
  if (token.startsWith(INBOX_TOKEN_PREFIX)) {
    const { data } = await service.from('api_keys').select('id, created_by, workspace_id').eq('key_hash', credentialHash(token)).maybeSingle();
    grant = data && { id: data.id, user_id: data.created_by ?? undefined, workspace_id: data.workspace_id };
  } else if (token.startsWith(INBOX_REFRESH_PREFIX)) {
    const { data } = await service.from('oauth_refresh_tokens').select('api_key_id, user_id, workspace_id')
      .eq('refresh_hash', credentialHash(token)).maybeSingle();
    grant = data && { id: data.api_key_id, user_id: data.user_id, workspace_id: data.workspace_id };
  }
  if (grant?.id && await endGrant(service, grant.id)) {
    await logEvent(request, 'oauth_token_revoked', { api_key_id: grant.id }, { user_id: grant.user_id, workspace_id: grant.workspace_id });
  }
  return new Response(null, { status: 200, headers: CORS });
}
