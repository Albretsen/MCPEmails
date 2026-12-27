import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { headerHeight } from '../src/ui/flightSky.ts';
import { porcelain } from '../src/ui/porcelain.ts';

test('the sky ends in the header without taking over a short window or iPad', () => {
  for (const [height, inset] of [[375, 0], [667, 20], [852, 59], [956, 62], [1366, 24]]) {
    const edge = headerHeight(height, inset);
    assert.ok(edge <= Math.round(height * .36));
    assert.ok(edge >= inset + 100 && edge <= inset + 178);
  }
});

test('account, opening and workspace artwork have no dependency on a stored theme or session', () => {
  const sky = readFileSync(new URL('../src/ui/SkyBackdrop.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(sky, /SecureStore|useAuth|air\.background/);
  assert.match(sky, /require\('\.\/cirrus\.png'\)/);
  assert.match(sky, /export function FlightHeader/);
  const list = readFileSync(new URL('../src/attention/SkyScrollView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(list, /DockPlane|strokeDasharray/);
  for (const theme of [porcelain.day, porcelain.night]) {
    assert.match(theme.page, /^#[0-9a-f]{6}$/);
  }
});

test('both native launch generators produce matching skies and Android opens on the canvas color', async t => {
  const root = mkdtempSync(join(tmpdir(), 'flight-launch-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const launch = createRequire(import.meta.url)('../plugins/withLaunchScreen.js');
  const config = launch({ name: 'Flight', slug: 'flight' });
  for (const platform of ['ios', 'android']) {
    const modRequest = { platform, platformProjectRoot: root, projectName: 'Flight', modName: 'dangerous', introspect: false };
    await config.mods[platform].dangerous({ ...config, modRequest, modResults: {} });
  }
  const res = join(root, 'app/src/main/res');
  for (const name of ['day', 'night'] as const) {
    const folder = name === 'day' ? '' : '-night';
    const android = readFileSync(join(res, 'drawable' + folder + '-nodpi/launch_sky.png'));
    const ios = readFileSync(join(root, 'Flight/Images.xcassets/LaunchSky.imageset', name + '.png'));
    assert.deepEqual(android, ios);
    assert.equal(ios.readUInt32BE(16), 8);
    assert.equal(ios.readUInt32BE(20), 512);
    assert.ok(readFileSync(join(res, 'values' + folder + '/launch.xml'), 'utf8').includes(porcelain[name].page));
  }
});
