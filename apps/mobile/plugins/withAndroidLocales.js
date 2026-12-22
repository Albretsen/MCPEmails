const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

// The Android manifest merger drops localeConfig when it comes from a library.
module.exports = config => withAndroidManifest(config, mod => {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
  application.$['android:localeConfig'] = '@xml/mcp_locales';
  return mod;
});
