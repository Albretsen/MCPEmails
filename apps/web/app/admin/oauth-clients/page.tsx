/**
 * /admin/oauth-clients: confidential OAuth clients (client_id + secret) for
 * directories that cannot use DCR or CIMD: Slack, the Microsoft 365 Agent
 * Store and Copilot Studio. Operators only (ADMIN_EMAILS).
 *
 * A secret is shown once, right after it is made, and stored only as a hash.
 */

import { requireAdmin } from '@/lib/admin/require-admin';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { TOOL_SCOPES } from '@/lib/oauth/metadata';
import { OAuthClientsAdmin, type ConfidentialClientRow } from './OAuthClientsAdmin';
import '../../../styles/admin-board.css';
import '../../../styles/admin-experiments.css';

export const metadata = {
  title: 'OAuth clients',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function OAuthClientsAdminPage() {
  await requireAdmin();

  const { data, error } = await createServiceRoleClient()
    .from('oauth_clients')
    .select('client_id, client_name, client_byline, redirect_uris, scopes_allowed, created_at, deactivated_at, oauth_client_secrets(secret_prefix, created_at, revoked_at)')
    .eq('client_type', 'confidential')
    .order('created_at', { ascending: false });

  return (
    <main className="board">
      <header className="bd-head">
        <h1>OAuth clients</h1>
        <p className="bd-head-sub">
          Confidential clients for Slack, the Microsoft 365 Agent Store and Copilot Studio. The secret is shown once.
        </p>
      </header>
      {error ? (
        <p className="xp-note xp-sum-bad">{`Could not load clients: ${error.message}`}</p>
      ) : (
        <OAuthClientsAdmin initialClients={(data ?? []) as ConfidentialClientRow[]} allScopes={[...TOOL_SCOPES]} />
      )}
    </main>
  );
}
