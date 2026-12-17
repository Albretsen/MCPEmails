import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { assertStagingSupabase } from '../../../scripts/staging-lib.mjs';

// Trust the repository's staging pin independently of the supplied URL/ref pair.
// Run before starting Metro. Never echo configuration values on failure.
export function verifyStaging(env) {
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const ref = env.EXPO_PUBLIC_STAGING_PROJECT_REF;
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const fail = () => { throw new Error('Invalid mobile staging configuration.'); };
  if (env.EXPO_PUBLIC_AUTH_ENV !== 'staging' || !key) fail();
  if (ref === 'eustaging' && url === 'https://staging.mcpemails.com') {
    try {
      const jwt = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
      if (jwt.role === 'anon' && (!jwt.ref || jwt.ref === ref)) return;
    } catch { /* fail closed */ }
    fail();
  }
  if (!/^[a-z]{20}$/.test(ref) ||
      url !== 'https://' + ref + '.supabase.co' || !key) fail();
  try {
    assertStagingSupabase(url);
    if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return;
    const jwt = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (jwt.role !== 'anon' || jwt.ref !== ref) fail();
  } catch {
    fail();
  }
}

if (import.meta.main) {
  const env = parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8'));
  verifyStaging(env);
}
