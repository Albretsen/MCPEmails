// Push capabilities are enabled at native build time only. Leave them off for
// development profiles without APNs and emulators without a Firebase project.
module.exports = ({ config }) => {
  const { releaseProfile, productionId } = require('./scripts/release-profile.cjs');
  const production = process.env.MOBILE_BUILD_PROFILE === 'production-release';
  if (production) {
    config.scheme = 'mcpemails';
    config.ios.bundleIdentifier = productionId;
    config.android.package = productionId;
    const { blocked } = require('./scripts/android-permissions.cjs');
    config.android.blockedPermissions = [...new Set([...(config.android.blockedPermissions ?? []), ...blocked])];
  }
  const number = releaseProfile(process.env, config);
  // Opt in during native generation only after the staging host is associated
  // and the iOS development profile includes Associated Domains. Never add
  // the entitlement to an extension or the store app.
  if (!production && process.env.EXPO_PUBLIC_AUTH_ENV === 'staging' &&
      process.env.MOBILE_STAGING_APP_LINKS === 'enabled' &&
      config.ios.bundleIdentifier === 'com.mcpemails.staging' && config.android.package === 'com.mcpemails.mobile.dev') {
    const host = 'mcp-emails-web-staging.vercel.app';
    const paths = ['inbox', 'assistant', 'assistant/claude', 'assistant/chatgpt', 'assistant/muse'];
    config.ios.associatedDomains = ['applinks:' + host];
    config.android.intentFilters = [{
      action: 'VIEW', autoVerify: true, category: ['DEFAULT', 'BROWSABLE'],
      data: paths.map(path => ({ scheme: 'https', host, path: '/continue-setup/' + path })),
    }];
  }
  if (number) {
    config.ios.buildNumber = String(number);
    config.android.versionCode = number;
    config.plugins = config.plugins.filter(entry => (Array.isArray(entry) ? entry[0] : entry) !== 'expo-dev-client');
  }
  config.ios.infoPlist = { ...config.ios.infoPlist, MCPReviewTeam: '$(DEVELOPMENT_TEAM)',
    CFBundleLocalizations: ['en', 'nb', 'es', 'fr', 'zh-Hans', 'de', 'pt', 'ja', 'it', 'ko'],
  };
  const environment = process.env.MOBILE_APNS_ENV;
  if (environment) {
    if (!production && environment !== 'development') throw new Error('Only sandbox APNs is supported');
    config.ios = { ...config.ios, entitlements: { ...config.ios.entitlements, 'aps-environment': environment } };
  }
  const file = process.env.MOBILE_GOOGLE_SERVICES_FILE;
  if (file) config.android = { ...config.android, googleServicesFile: file };
  return config;
};
