import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const { releaseProfile } = load('../scripts/release-profile.cjs');
const config = load('../app.json').expo;
const key = (role: string, ref = 'eustaging') => 'header.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.sig';
const valid = {
  MOBILE_BUILD_PROFILE: 'staging-release', EXPO_PUBLIC_MOBILE_PROFILE: 'staging-release',
  EXPO_PUBLIC_AUTH_ENV: 'staging', EXPO_PUBLIC_STAGING_PROJECT_REF: 'eustaging',
  EXPO_PUBLIC_SUPABASE_URL: 'https://staging.mcpemails.com', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon'),
  MOBILE_APNS_ENV: 'development', EXPO_PUBLIC_TEST_SIGN_IN: 'disabled', MOBILE_BUILD_NUMBER: '7',
  MOBILE_GOOGLE_SERVICES_FILE: 'private.json',
};
const firebase = (project = 'mcpemails-staging', pkg = config.android.package) => JSON.stringify({
  project_info: { project_id: project }, client: [{ client_info: { android_client_info: { package_name: pkg } } }],
});
test('staging release requires every pin and rejects mixed credentials and test shortcuts', () => {
  assert.equal(releaseProfile({}, config), null);
  assert.equal(releaseProfile(valid, config, () => firebase()), 7);
  for (const field of Object.keys(valid)) {
    assert.throws(() => releaseProfile({ ...valid, [field]: undefined }, config,
      (path: string) => { if (!path) throw Error(); return firebase(); }), /Invalid staging/, field);
  }
  for (const changes of [
    { MOBILE_BUILD_PROFILE: 'production' }, { EXPO_PUBLIC_AUTH_ENV: 'fixture' },
    { EXPO_PUBLIC_SUPABASE_URL: 'https://mcpemails.com' }, { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('service_role') },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon', 'other') }, { MOBILE_APNS_ENV: 'production' },
    { EXPO_PUBLIC_TEST_SIGN_IN: 'enabled' }, { EXPO_PUBLIC_PAIRED_FIXTURE: 'enabled' },
    { EXPO_PUBLIC_MOBILE_ATTENTION: 'enabled' }, { MOBILE_BUILD_NUMBER: '1.1' },
  ]) assert.throws(() => releaseProfile({ ...valid, ...changes }, config, () => firebase()), /Invalid staging/);
  for (const file of [firebase('other'), firebase(undefined, 'other'), '{}', 'invalid']) {
    assert.throws(() => releaseProfile(valid, config, () => file), /Invalid staging/);
  }
});
