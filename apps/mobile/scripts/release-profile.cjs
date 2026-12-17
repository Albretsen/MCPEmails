// Only EU staging has an approved server and push route. Reject every other
// profile until a separately pinned server, Auth and signing setup exists.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

function releaseProfile(env, config, read = readFileSync) {
  if (!env.MOBILE_BUILD_PROFILE && !env.EXPO_PUBLIC_MOBILE_PROFILE) return null;
  const fail = () => { throw new Error('Invalid staging release configuration'); };
  const profile = env.MOBILE_BUILD_PROFILE;
  const ref = env.EXPO_PUBLIC_STAGING_PROJECT_REF;
  const managed = profile === 'managed-staging-release';
  const pinned = managed
    ? /^[a-z]{20}$/.test(ref)
      && createHash('sha256').update(ref).digest('hex') === '2aca77c8801b088e0f953c1e80ac1483d04e555127f7025a21eaa0db4da3a3ca'
      && env.EXPO_PUBLIC_SUPABASE_URL === 'https://' + ref + '.supabase.co'
    : profile === 'staging-release' && ref === 'eustaging' && env.EXPO_PUBLIC_SUPABASE_URL === 'https://staging.mcpemails.com';
  if (!pinned || env.EXPO_PUBLIC_MOBILE_PROFILE !== profile || env.EXPO_PUBLIC_AUTH_ENV !== 'staging'
    || env.EXPO_PUBLIC_TEST_SIGN_IN !== 'disabled' || env.EXPO_PUBLIC_PAIRED_FIXTURE !== undefined
    || env.EXPO_PUBLIC_MOBILE_ATTENTION !== undefined || env.MOBILE_FIXTURE_CLI !== undefined
    || env.MOBILE_APNS_ENV !== 'development' || config.scheme !== 'mcpemails-dev'
    || config.android.package !== 'com.mcpemails.mobile.dev' || config.ios.bundleIdentifier !== 'com.mcpemails.staging'
    || !/^[1-9][0-9]{0,8}$/.test(env.MOBILE_BUILD_NUMBER)) fail();
  try {
    const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!(managed && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key))) {
      if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) fail();
      const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url'));
      if (claims.role !== 'anon' || ((managed || claims.ref !== undefined) && claims.ref !== ref)) fail();
    }
    const firebase = JSON.parse(read(env.MOBILE_GOOGLE_SERVICES_FILE, 'utf8'));
    if (firebase.project_info.project_id !== 'mcpemails-staging' || firebase.private_key
      || !firebase.client.some(c => c.client_info.android_client_info.package_name === config.android.package)) fail();
  } catch { fail(); }
  return Number(env.MOBILE_BUILD_NUMBER);
}

module.exports = { releaseProfile };
