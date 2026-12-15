import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { certificate, ready } from './trust.mjs';
import { tunnel } from './tunnel.mjs';

const [, , base, provider, remote, host, chrome] = process.argv;
let browser, proxy, session;
let stage = 'configuration';
try {
  if (!net.isIPv4(host) || !['gmail', 'outlook'].includes(provider) ||
      !/^eu-parity-[a-f0-9]{40}\/self-host\/eu-stack\/oauth$/.test(remote) ||
      process.stdin.isTTY || process.versions.node.split('.')[0] !== '24') throw Error();
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const bytes = readFileSync(0);
  if (bytes.length > 16384) throw Error();
  const config = JSON.parse(bytes.toString());
  if (config.provider !== provider || config.loopbackCallback) throw Error();
  const local = net.createServer();
  local.listen(0, '127.0.0.1');
  await once(local, 'listening');
  const port = local.address().port;
  local.close();
  stage = 'private mTLS listener';
  session = spawn('/usr/bin/ssh', [
    '-T', '-F', '/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'ForwardAgent=no',
    '-o', 'UserKnownHostsFile=' + base + '/known_hosts', '-i', base + '/operator',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=2', '-L', '127.0.0.1:' + port + ':127.0.0.1:18443',
    'deploy@' + host, 'cd ' + remote + ' && bash operator/host',
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  session.stdin.on('error', () => {});
  session.stdin.end(bytes, () => bytes.fill(0));
  const done = once(session, 'close');
  for (let i = 0; ; i++) {
    if (i >= 30 || session.exitCode !== null || session.signalCode !== null) throw Error();
    try { await ready(base, port); break; } catch { await delay(500); }
  }
  stage = 'temporary browser';
  proxy = await tunnel(provider, port);
  browser = await chromium.launch({
    headless: false, executablePath: chrome,
    args: ['--disable-background-networking', '--disable-quic'],
  });
  const context = await browser.newContext({
    acceptDownloads: false, serviceWorkers: 'block', proxy: { server: proxy.url },
    clientCertificates: [certificate(base)],
  });
  const page = await context.newPage();
  console.log('In the empty temporary Chrome window, go to https://eu-staging.mcpemails.com/auth/' + provider);
  console.log('Use only the dedicated test account. Record only verified or failed. The session expires in ten minutes.');
  stage = 'private session';
  await Promise.race([done, page.waitForEvent('close', { timeout: 610000 })]);
  if (session.exitCode !== 0) throw Error();
} catch {
  console.error('Operator session ended at ' + stage + '. Check loopback recovery if interrupted.');
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  proxy?.close();
  if (session?.exitCode === null) session.kill();
}
