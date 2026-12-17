import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGING_SUPABASE_REF } from '../../../scripts/staging-lib.mjs';
import { verifyStaging } from '../scripts/verify-staging.mjs';

function config(project) {
  return {
    EXPO_PUBLIC_AUTH_ENV: 'staging',
    EXPO_PUBLIC_STAGING_PROJECT_REF: project,
    EXPO_PUBLIC_SUPABASE_URL: 'https://' + project + '.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  };
}

test('only the repository-pinned staging origin passes launcher preflight', () => {
  assert.doesNotThrow(() => verifyStaging(config(STAGING_SUPABASE_REF)));
  assert.throws(() => verifyStaging(config('b'.repeat(20))));
  assert.throws(() => verifyStaging({ ...config(STAGING_SUPABASE_REF), EXPO_PUBLIC_AUTH_ENV: 'production' }));
});

test('EU launcher preflight rejects other origins, environments, key roles and project claims', () => {
  const key = claims => 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test';
  const env = {
    ...config('eustaging'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://staging.mcpemails.com',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key({ role: 'anon', ref: 'eustaging' }),
  };
  assert.doesNotThrow(() => verifyStaging(env));
  assert.doesNotThrow(() => verifyStaging({ ...env, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key({ role: 'anon' }) }));
  for (const invalid of [
    { EXPO_PUBLIC_AUTH_ENV: 'production' },
    { EXPO_PUBLIC_SUPABASE_URL: 'https://staging.mcpemails.com.example.org' },
    { EXPO_PUBLIC_SUPABASE_URL: 'https://eustaging.supabase.co' },
    { EXPO_PUBLIC_STAGING_PROJECT_REF: STAGING_SUPABASE_REF },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key({ role: 'service_role' }) },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key({ role: 'anon', ref: STAGING_SUPABASE_REF }) },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' },
  ]) assert.throws(() => verifyStaging({ ...env, ...invalid }));
});
