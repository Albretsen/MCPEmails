import { chmodSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { createServer as https } from 'node:https';
import { join } from 'node:path';
import { grantRoutes, dashboardRoutes } from './routes.mjs';
import { openAccounts } from '../persistent/accounts.mjs';
import * as page from '../dashboard/page.mjs';

const base = '/srv/eu/mail-oauth';
const socket = base + '/run/dashboard.sock';
const readTLS = name => readFileSync(join(process.env.CREDENTIALS_DIRECTORY, name));
const readCred = name => readFileSync(join(process.env.CREDENTIALS_DIRECTORY, name), 'utf8').trim();
const limits = { requestTimeout: 15_000, headersTimeout: 10_000, keepAliveTimeout: 5_000 };

function listener(route) {
  return async (req, res) => {
    try {
      const [status, headers, body = ''] = await route(req);
      res.writeHead(status, {
        'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
        'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
      res.end(body);
    } catch {
      if (!res.headersSent) res.writeHead(503, { 'Cache-Control': 'no-store' });
      res.end();
    }
  };
}

async function main() {
  if (process.versions.node.split('.')[0] !== '24' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error();
  process.umask(0o077);
  const accounts = JSON.parse(readCred('accounts'));
  if (!Array.isArray(accounts) || !accounts.length || accounts.some(a => a.loopbackCallback !== true)) throw Error();
  const store = openAccounts({ directory: base + '/state', key: readCred('key'), accounts });
  const op = https({
    ...limits, cert: readTLS('front.crt'), key: readTLS('front.key'), ca: readTLS('ca.crt'),
    minVersion: 'TLSv1.2', requestCert: true, rejectUnauthorized: true, handshakeTimeout: 10_000,
  }, listener(grantRoutes(store)));
  const ui = http(limits, listener(dashboardRoutes(store, page)));
  // The exclusive service lock is held before removing any stale socket.
  const old = lstatSync(socket, { throwIfNoEntry: false });
  if (old) {
    if (!old.isSocket() || old.uid !== process.getuid()) throw Error();
    unlinkSync(socket);
  }
  for (const server of [op, ui]) server.on('error', () => process.exit(1));
  await new Promise(resolve => op.listen(19443, '127.0.0.1', resolve));
  await new Promise(resolve => ui.listen(socket, resolve));
  // Only the gateway group can reach this socket through the 0710 directory.
  chmodSync(socket, 0o660);
  const stop = store.startWorker();
  process.once('SIGTERM', () => {
    stop();
    op.close();
    ui.close();
  });
  console.log('Private mailbox worker started');
}
main().catch(() => process.exit(1));
