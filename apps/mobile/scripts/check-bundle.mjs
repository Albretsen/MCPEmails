import { readFileSync } from 'node:fs';

import release from './release-profile.cjs';
import { STAGING_SUPABASE_REF } from '../../../scripts/staging-lib.mjs';
import { verifyStaging } from './verify-staging.mjs';

const profile = process.env.MOBILE_BUILD_PROFILE ?? 'staging-release';
const managed = profile === 'managed-staging-release';
const ref = process.env.EXPO_PUBLIC_STAGING_PROJECT_REF;
const origin = process.env.EXPO_PUBLIC_SUPABASE_URL;
const production = profile === 'production-release';
if (process.argv.length < 3) throw new Error('Missing release bundle');
if (production) {
  if (!release.productionAuth(process.env)) throw new Error('Invalid production bundle profile');
} else {
  if ((!managed && profile !== 'staging-release') || (managed ? ref === 'eustaging' : ref !== 'eustaging') ||
      (process.env.EXPO_PUBLIC_MOBILE_PROFILE && process.env.EXPO_PUBLIC_MOBILE_PROFILE !== profile)) {
    throw new Error('Invalid staging bundle profile');
  }
  verifyStaging({ ...process.env, EXPO_PUBLIC_AUTH_ENV: process.env.EXPO_PUBLIC_AUTH_ENV ?? 'staging' });
}
const forbidden = production ? ['staging.mcpemails.com', STAGING_SUPABASE_REF, 'mcpemails-dev', 'com.mcpemails.staging']
  : ['https://mcpemails.com/api/mobile', 'swvaxorwumispmjaaszb'];
const api = production ? 'https://mcpemails.com/api/mobile' : 'https://staging.mcpemails.com/api/mobile';

for (const file of process.argv.slice(2)) {
  const bundle = readFileSync(file).toString('latin1');
  if (!origin || !bundle.includes(origin) ||
      (production ? !bundle.includes('mcpemails://auth/callback') : !ref || !bundle.includes(ref)) ||
      (managed && !bundle.includes('https://staging.mcpemails.com/api/security/sessions'))) {
    throw new Error('Missing release Auth origin or admission route');
  }
  const publicKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!bundle.includes(api) || !publicKey || !bundle.includes(publicKey)) {
    throw new Error('Missing release API or Auth configuration');
  }
  for (const marker of ['attention-sample-v1', 'fixture-bootstrap.json', 'X-MCPEmails-Fixture', 'mobile@fixture.invalid',
    '127.0.0.1:55471', '127.0.0.1:55473', 'Simulate verification', ...forbidden]) {
    if (bundle.includes(marker)) throw new Error('Unexpected release content: ' + marker);
  }
}
