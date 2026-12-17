// Push capabilities are enabled at native build time only. Leave them off for
// development profiles without APNs and emulators without a Firebase project.
module.exports = ({ config }) => {
  const number = require('./scripts/release-profile.cjs').releaseProfile(process.env, config);
  if (number) {
    config.ios.buildNumber = String(number);
    config.android.versionCode = number;
    config.plugins = config.plugins.filter(entry => (Array.isArray(entry) ? entry[0] : entry) !== 'expo-dev-client');
  }
  // Managed Auth has no direct-host push worker or shared review grant.
  if (process.env.MOBILE_BUILD_PROFILE === 'managed-staging-release') return config;
  const environment = process.env.MOBILE_APNS_ENV;
  if (environment) {
    if (environment !== 'development') throw new Error('Only sandbox APNs is supported');
    config.ios = { ...config.ios, entitlements: { ...config.ios.entitlements, 'aps-environment': environment } };
  }
  const file = process.env.MOBILE_GOOGLE_SERVICES_FILE;
  if (file) config.android = { ...config.android, googleServicesFile: file };
  return config;
};
