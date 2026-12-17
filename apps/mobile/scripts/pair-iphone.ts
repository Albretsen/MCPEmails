// Local operator tool. Provision only the paired development app, never the bundle.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loginFixture } from './fixture-auth.ts';
import { deviceGrant, pairing, type Pairing } from '../src/auth/deviceGrant.ts';
import { isAppData } from '../src/settings/contract.ts';

async function pair(device: string) {
  const simulator = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(device);
  const emulator = /^emulator-[0-9]{4,5}$/.test(device);
  if (!simulator && !emulator && !/^([0-9a-f]{8}-[0-9a-f]{16}|[0-9a-f]{40})$/i.test(device)) throw new Error();
  let refresh = '', anonKey = '';
  const session = await loginFixture(undefined, async (url, init) => {
    const response = await fetch(url, init);
    if (response.ok && String(url) === 'https://staging.mcpemails.com/auth/v1/token?grant_type=password') {
      refresh = (await response.clone().json()).refresh_token;
      anonKey = new Headers(init?.headers).get('apikey') ?? '';
    }
    return response;
  });
  let sent = false;
  const directory = mkdtempSync(join(tmpdir(), 'mobile-pair-'));
  try {
    const { userId, workspaceId, inboxIds } = session.scope;
    let next: Pairing = pairing(JSON.stringify({ refresh, anonKey, userId, workspaceId, inboxIds }));
    const client = await deviceGrant(fetch, next, async value => { next = value; }, () => {});
    const data = await client.request('/settings');
    if (!isAppData(data) || data.user.id !== userId || data.workspaceId !== workspaceId || !data.canWrite || data.noDelivery !== true) throw new Error();
    const path = join(directory, 'fixture-bootstrap.json');
    writeFileSync(path, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
    if (simulator) {
      const container = execFileSync('xcrun', ['simctl', 'get_app_container', device, 'com.mcpemails.staging', 'data'],
        { encoding: 'utf8' }).trim();
      if (!container.startsWith('/')) throw new Error();
      writeFileSync(join(container, 'Library/Caches/fixture-bootstrap.json'), JSON.stringify(next), { mode: 0o600, flag: 'wx' });
    } else if (emulator) {
      execFileSync('adb', ['-s', device, 'shell', '-T', 'run-as', 'com.mcpemails.mobile.dev', 'sh', '-c',
        "'umask 077; set -C; cat > cache/fixture-bootstrap.json'"], {
        input: JSON.stringify(next), stdio: ['pipe', 'ignore', 'ignore'], timeout: 15000,
      });
    } else execFileSync('xcrun', ['devicectl', 'device', 'copy', 'to', '--device', device,
      '--domain-type', 'appDataContainer', '--domain-identifier', 'com.mcpemails.staging',
      '--source', path, '--destination', 'Library/Caches/fixture-bootstrap.json'], { stdio: 'ignore', timeout: 45000 });
    sent = true;
    console.log('Verified the private staging session and transferred the pairing file.');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    if (!sent) await session.revoke();
  }
}
pair(process.argv[2]).catch(() => {
  console.error('Pairing failed. Check staging, the installed development build and the unlocked device.');
  process.exitCode = 1;
});
