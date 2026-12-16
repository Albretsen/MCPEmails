import { notFound, redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { directIngress, directStagingReady } from '@/lib/deploy/direct-staging';
import { mayUseThisDeployment } from '@/lib/env/app-env';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';

// Installed only on the isolated EU staging database. Keep this RPC out of
// the shared production schema. The caller cannot choose a workspace or user.
type PanelDB = {
  rpc(name: 'mobile_fixture_panel', params: {
    p_operator: string; p_operation: string; p_data: unknown;
  }): PromiseLike<{ data: unknown; error: unknown }>;
};

export async function runPanel(operatorId: string, operation: string, data: unknown) {
  if (!directStagingReady()) throw new Error('Panel unavailable');
  const db = createServiceRoleClient() as unknown as PanelDB;
  const result = await db.rpc('mobile_fixture_panel', {
    p_operator: operatorId, p_operation: operation, p_data: data ?? {},
  });
  if (result.error || !result.data) throw new Error('Panel unavailable');
  return result.data;
}

export async function panelOperator(page = false): Promise<string> {
  if (!directIngress(await headers())) notFound();
  const auth = await createClient();
  const { data: { user }, error } = await auth.auth.getUser();
  if (error || !user) {
    if (page) redirect('/login?redirect=%2Fadmin%2Fgrowth%2Ftest-account');
    notFound();
  }
  if (user.is_anonymous || !user.email_confirmed_at || !mayUseThisDeployment(user.email)) notFound();
  const { data, error: claimError } = await auth.auth.getClaims();
  const claims = data?.claims;
  if (claimError || claims?.sub !== user.id || !claims.session_id || claims.role !== 'authenticated') notFound();
  const sessions = await auth.rpc('get_current_user_sessions');
  if (sessions.error || !sessions.data?.some(s => s.id === claims.session_id &&
    (!s.not_after || Date.parse(s.not_after) > Date.now()))) notFound();
  const access = await runPanel(user.id, 'access', {}).catch(() => null);
  if (!access || typeof access !== 'object' || !('allowed' in access) || access.allowed !== true) notFound();
  return user.id;
}
