import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createFlow } from './verify.mjs';

// This command intentionally emits no diagnostics containing request or
// provider details. The operator polls /healthz and retrieves /result once.
async function readInput() {
  if (process.stdin.isTTY) throw Error();
  const input = Buffer.alloc(16384);
  let offset = 0;
  try {
    for await (const chunk of process.stdin) {
      if (offset + chunk.length > input.length) throw Error();
      offset += chunk.copy(input, offset);
      chunk.fill(0);
    }
    return JSON.parse(input.toString('utf8', 0, offset));
  } finally {
    input.fill(0);
  }
}

async function main() {
  if (process.versions.node.split('.')[0] !== '24' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error();
  const read = file => readFileSync(join(homedir(), 'eu-state', 'operator-tls', file));
  const flow = createFlow(await readInput(), fetch, Date.now, phases => {
    process.stdout.write(phases + '\n');
  });
  const server = createServer({
    cert: read('front.crt'), key: read('front.key'), ca: read('ca.crt'),
    minVersion: 'TLSv1.2', requestCert: true, rejectUnauthorized: true,
    requestTimeout: 15_000, headersTimeout: 10_000, handshakeTimeout: 10_000,
  }, async (req, res) => {
    try {
      const [status, headers, body = ''] = await flow(req);
      res.writeHead(status, {
        'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
        'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
      res.end(body);
      if (req.url === '/result' && body) setTimeout(() => process.exit(0), 3000);
    } catch {
      res.destroy();
    }
  });
  server.on('error', () => process.exit(1));
  const port = process.env.EU_OPERATOR_LOOPBACK === '1' ? 18443 : 19443;
  server.listen(port, '127.0.0.1');
}
setTimeout(() => process.exit(1), 600_000).unref();
main().catch(() => process.exit(1));
