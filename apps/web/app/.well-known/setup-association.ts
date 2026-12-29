import { managedStagingReady } from '@/lib/env/app-env';

const host = 'mcp-emails-web-staging.vercel.app';
const headers = { 'Cache-Control': 'no-store' };
const relation = 'delegate_permission/common.handle_all_urls';

// Match the staging manifest exactly. Never claim unrelated sign-in, OAuth,
// dashboard or marketing paths, or arbitrary future assistant identifiers.
const components = [
  '/continue-setup/inbox',
  '/continue-setup/assistant',
  '/continue-setup/assistant/claude',
  '/continue-setup/assistant/chatgpt',
  '/continue-setup/assistant/muse',
].map(path => ({ '/': path }));

function unavailable() {
  return new Response(null, { status: 404, headers });
}

export function setupAssociation(request: Request, platform: 'ios' | 'android') {
  const requestHost = request.headers.get('host');
  if (!managedStagingReady() || new URL(request.url).origin !== 'https://' + host ||
      (requestHost !== null && requestHost.toLowerCase() !== host)) return unavailable();

  if (platform === 'ios') {
    // The staging provisioning profile's verified application identifier prefix.
    const team = process.env.APPLE_TEAM_ID;
    if (!team || !/^[A-Z0-9]{10}$/.test(team)) return unavailable();
    return Response.json({
      applinks: { details: [{ appIDs: [team + '.com.mcpemails.staging'], components }] },
    }, { headers });
  }

  // Same independently verified staging signer pin as verify-android-apk.sh.
  // There is deliberately no fallback to a development or upload certificate.
  const pin = process.env.MOBILE_CERT_SHA256;
  if (!pin || !/^[a-f0-9]{64}$/.test(pin)) return unavailable();
  const fingerprint = pin.toUpperCase().match(/../g)!.join(':');
  return Response.json([{
    relation: [relation],
    target: {
      namespace: 'android_app',
      package_name: 'com.mcpemails.mobile.dev',
      sha256_cert_fingerprints: [fingerprint],
    },
    // Android 15+ can narrow the app's manifest filters on the server too.
    relation_extensions: {
      [relation]: { dynamic_app_link_components: [...components, { '/': '*', exclude: true }] },
    },
  }], { headers });
}
