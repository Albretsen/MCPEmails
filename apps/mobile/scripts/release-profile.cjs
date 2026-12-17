// Only EU staging has an approved server and push route. Reject every other
// profile until a separately pinned server, Auth and signing setup exists.
const { readFileSync } = require('node:fs');

function releaseProfile(env, config, read = readFileSync) {
  if (!env.MOBILE_BUILD_PROFILE && !env.EXPO_PUBLIC_MOBILE_PROFILE) return null;
  const fail = () => { throw new Error('Invalid staging release configuration'); };
  if (env.MOBILE_BUILD_PROFILE !== 'staging-release' || env.EXPO_PUBLIC_MOBILE_PROFILE !== 'staging-release'
    || env.EXPO_PUBLIC_AUTH_ENV !== 'staging' || env.EXPO_PUBLIC_STAGING_PROJECT_REF !== 'eustaging'
    || env.EXPO_PUBLIC_SUPABASE_URL !== 'https://staging.mcpemails.com'
    || env.EXPO_PUBLIC_TEST_SIGN_IN !== 'disabled' || env.EXPO_PUBLIC_PAIRED_FIXTURE !== undefined
    || env.EXPO_PUBLIC_MOBILE_ATTENTION !== undefined || env.MOBILE_FIXTURE_CLI !== undefined
    || env.MOBILE_APNS_ENV !== 'development' || config.scheme !== 'mcpemails-dev'
    || config.android.package !== 'com.mcpemails.mobile.dev' || config.ios.bundleIdentifier !== 'com.mcpemails.staging'
    || !/^[1-9][0-9]{0,8}$/.test(env.MOBILE_BUILD_NUMBER)) fail();
  try {
    const parts = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.split('.');
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url'));
    if (parts.length !== 3 || !parts[2] || claims.role !== 'anon' || (claims.ref && claims.ref !== 'eustaging')) fail();
    const firebase = JSON.parse(read(env.MOBILE_GOOGLE_SERVICES_FILE, 'utf8'));
    if (firebase.project_info.project_id !== 'mcpemails-staging' || firebase.private_key
      || !firebase.client.some(c => c.client_info.android_client_info.package_name === config.android.package)) fail();
  } catch { fail(); }
  return Number(env.MOBILE_BUILD_NUMBER);
}

module.exports = { releaseProfile };
