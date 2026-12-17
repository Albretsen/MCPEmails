// Push capabilities are enabled at native build time only. Leave them off for
// development profiles without APNs and emulators without a Firebase project.
module.exports = ({ config }) => {
  const environment = process.env.MOBILE_APNS_ENV;
  if (environment) {
    if (environment !== 'development') throw new Error('Only sandbox APNs is supported');
    config.ios = { ...config.ios, entitlements: { ...config.ios.entitlements, 'aps-environment': environment } };
  }
  const file = process.env.MOBILE_GOOGLE_SERVICES_FILE;
  if (file) config.android = { ...config.android, googleServicesFile: file };
  return config;
};
