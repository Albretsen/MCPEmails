type Config = { version?: string; ios?: { buildNumber?: string }; android?: { versionCode?: number } } | null;

// "0.2.0 (12)" matches what the stores and TestFlight show. app.config.js only
// sets a build number for release builds, so a development build shows "0.2.0".
export function installedVersion(config: Config, platform: string) {
  if (!config?.version) return null;
  const build = platform === 'android' ? config.android?.versionCode : config.ios?.buildNumber;
  return build ? `${config.version} (${build})` : config.version;
}
