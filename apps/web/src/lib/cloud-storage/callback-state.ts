import { createHmac } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types.ts';

type Db = SupabaseClient<Database>;
type Attempt = { user_id: string; workspace_id: string; provider: string; redirect_uri: string; state: string };

// Only a completed exchange can leave a receipt. Its separate namespace cannot
// be used as an OAuth state. Never persist a code or the original nonce again.
function receipt(a: Attempt, code: string) {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || key.length !== 64) throw new Error('Missing encryption configuration');
  const hash = createHmac('sha256', key).update(JSON.stringify([
    'cloud-return-v1', a.user_id, a.workspace_id, a.provider, a.redirect_uri, a.state, code,
  ])).digest('base64url');
  return { ...a, state: 'done.' + hash };
}

export async function rememberSuccess(db: Db, a: Attempt, code: string, expires: string) {
  const end = Math.min(Date.parse(expires), Date.now() + 120_000);
  if (end <= Date.now()) return;
  await db.from('oauth_states').insert({ ...receipt(a, code), expires_at: new Date(end).toISOString() });
}

export async function claimCallback(db: Db, a: Attempt, code: string | null) {
  if (!/^cs\.[A-Za-z0-9_-]{43}$/.test(a.state)) return null;
  // DELETE RETURNING is the claim. Two concurrent callbacks must never both
  // reach the provider's single-use token endpoint.
  const { data, error } = await db.from('oauth_states').delete().match(a)
    .gt('expires_at', new Date().toISOString()).select('expires_at').maybeSingle();
  if (error) return null;
  if (data) return { expires: data.expires_at };
  if (!code) return null;
  const match = receipt(a, code);
  // A duplicate navigation can race the first response. Wait briefly for
  // the write without ever redeeming the same authorization code twice.
  for (const delay of [0, 300, 900]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const { data: done, error: lookupError } = await db.from('oauth_states').select('id').match(match)
      .gt('expires_at', new Date().toISOString()).maybeSingle();
    if (lookupError) break;
    if (done) return { replay: true };
  }
  return null;
}
