import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installedVersion } from '../src/settings/version.ts';

test('settings shows the version and build number the stores show', () => {
  const config = { version: '0.2.0', ios: { buildNumber: '13' }, android: { versionCode: 14 } };
  assert.equal(installedVersion(config, 'ios'), '0.2.0 (13)');
  assert.equal(installedVersion(config, 'android'), '0.2.0 (14)');
  assert.equal(installedVersion({ version: '0.2.0', ios: {}, android: {} }, 'ios'), '0.2.0');
  assert.equal(installedVersion(null, 'ios'), null);
});
