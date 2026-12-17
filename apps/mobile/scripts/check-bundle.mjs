import { readFileSync } from 'node:fs';

for (const file of process.argv.slice(2)) {
  const bundle = readFileSync(file).toString('latin1');
  const origin = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const ref = process.env.EXPO_PUBLIC_STAGING_PROJECT_REF;
  const managed = process.env.MOBILE_BUILD_PROFILE === 'managed-staging-release';
  if (!origin || !ref || !bundle.includes(origin) || !bundle.includes(ref) ||
      (managed && !bundle.includes('https://staging.mcpemails.com/api/security/sessions'))) {
    throw new Error('Missing staging Auth origin or admission route');
  }
  const publicKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!bundle.includes('https://staging.mcpemails.com/api/mobile') || !publicKey || !bundle.includes(publicKey)) {
    throw new Error('Missing staging API or Auth configuration');
  }
  for (const marker of ['attention-sample-v1', 'fixture-bootstrap.json', 'X-MCPEmails-Fixture', 'mobile@fixture.invalid',
    '127.0.0.1:55471', '127.0.0.1:55473', 'Simulate verification', 'https://mcpemails.com/api/mobile']) {
    if (bundle.includes(marker)) throw new Error('Unexpected release content: ' + marker);
  }
}
