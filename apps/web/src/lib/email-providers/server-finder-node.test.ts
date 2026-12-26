/**
 * Run: npm run test:server-finder
 *
 * The network half, against local TLS servers with a certificate made for the
 * run. The first test is a crash that took the whole process down with no
 * error: closing the STARTTLS socket and the one under it (Node 24).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import tls from 'node:tls';
import { findServersWithin, probeMailServer, publicAddress } from './server-finder-node.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'server-finder-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2',
  '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem'), '-subj', '/CN=mail.example.com', '-addext', 'subjectAltName=DNS:mail.example.com'], { stdio: 'ignore' });
const key = readFileSync(path.join(dir, 'key.pem'));
const cert = readFileSync(path.join(dir, 'cert.pem'), 'utf8');
rmSync(dir, { recursive: true });

const servers: net.Server[] = [];
after(() => servers.forEach((server) => server.close()));

/** Everything any test server was sent, to prove no login ever is. */
const received: string[] = [];
const quiet = (socket: net.Socket) => {
  socket.on('error', () => {});
  return socket;
};

async function listen(server: net.Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as net.AddressInfo).port;
}

const speaking = (greeting: string) => listen(tls.createServer({ key, cert }, (socket) => {
  quiet(socket).write(greeting);
  socket.on('data', (data) => { received.push(data.toString()); socket.end('* BYE\r\n'); });
}));

const submission = () => listen(net.createServer((socket) => {
  quiet(socket).write('220 hello ESMTP\r\n');
  const onData = (data: Buffer) => {
    received.push(data.toString());
    if (data.toString().startsWith('EHLO')) {
      // Split mid-reply, as a slow server does.
      socket.write('250-hello\r\n250-SIZE 1000\r\n');
      setImmediate(() => socket.write('250 STARTTLS\r\n'));
    } else if (data.toString().startsWith('STARTTLS')) {
      socket.off('data', onData);
      socket.write('220 go ahead\r\n');
      quiet(new tls.TLSSocket(socket, { isServer: true, key, cert })).on('data', (late: Buffer) => received.push(late.toString()));
    }
  };
  socket.on('data', onData);
}));

const NO = { ok: false, untrusted: false, cert: null };
const imap = (port: number, host = 'mail.example.com') => ({ protocol: 'imap' as const, host, address: '127.0.0.1', port, security: 'tls' as const });
const smtp = (port: number, host = 'mail.example.com') => ({ protocol: 'smtp' as const, host, address: '127.0.0.1', port, security: 'starttls' as const });

test('STARTTLS: hundreds of probes in a row leave the process standing', async () => {
  const port = await submission();
  for (let round = 0; round < 15; round += 1) {
    const answers = await Promise.all(Array.from({ length: 20 }, () => probeMailServer(smtp(port), { ca: cert })));
    assert.ok(answers.every((answer) => answer.ok));
  }
});

test('the name decides: right name yes, another name no, with the certificate to look at', async () => {
  const imapPort = await speaking('* OK ready\r\n');
  const smtpPort = await submission();
  assert.deepEqual(await probeMailServer(imap(imapPort), { ca: cert }), { ok: true });
  for (const target of [imap(imapPort, 'mail.example.org'), smtp(smtpPort, 'mail.example.org')]) {
    const answer = await probeMailServer(target, { ca: cert });
    assert.equal(!answer.ok && answer.untrusted, true);
    assert.equal(!answer.ok && answer.cert?.subjectaltname, 'DNS:mail.example.com');
  }
});

test('no certificate that holds: a no, from a server that is there', async () => {
  const none = await listen(tls.createServer({}).on('tlsClientError', () => {}));
  for (const target of [imap(await speaking('* OK ready\r\n')), smtp(await submission()), imap(none)]) {
    assert.deepEqual(await probeMailServer(target), { ok: false, untrusted: true, cert: null });
  }
});

test('only a mail greeting counts', async () => {
  const web = await speaking('HTTP/1.1 400 Bad Request\r\n\r\n');
  const wrong = await speaking('220 hello ESMTP\r\n');
  const refusing = await speaking('* BYE too many connections\r\n');
  for (const port of [web, wrong, refusing]) assert.deepEqual(await probeMailServer(imap(port), { ca: cert }), NO);
});

test('a server that hangs up, never speaks, or is not there ends as a no', async () => {
  const slam = await listen(net.createServer((socket) => socket.destroy()));
  const silent = await listen(net.createServer(quiet));
  const gone = await listen(net.createServer());
  servers.pop()?.close();
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 60);
  for (const port of [slam, silent, gone]) {
    assert.deepEqual(await probeMailServer(imap(port), { ca: cert, signal: abort.signal }), NO);
    assert.deepEqual(await probeMailServer(smtp(port), { ca: cert, signal: abort.signal }), NO);
  }
});

test('a server that connects and never speaks, or never answers at all, is given up on', async () => {
  const silent = await listen(net.createServer(quiet));
  const took = async (work: Promise<unknown>) => {
    const started = Date.now();
    assert.deepEqual(await work, NO);
    return Date.now() - started;
  };
  assert.ok(await took(probeMailServer(imap(silent), { ca: cert, probeMs: 60 })) < 1000);
  assert.ok(await took(probeMailServer(smtp(silent), { ca: cert, probeMs: 60 })) < 1000);
  // TEST-NET-1: nobody is there. Some networks refuse at once, most say nothing.
  assert.ok(await took(probeMailServer({ ...imap(993), address: '192.0.2.1' }, { connectMs: 60 })) < 1000);
});

test('a search keeps its budget whatever hangs, then closes what is open', async () => {
  const never = new Promise<never>(() => {});
  let signal: AbortSignal | undefined;
  const hanging = (given: AbortSignal) => {
    signal = given;
    return { address: () => never, probe: () => never, alias: { resolveCname: () => never, reverse: () => never, lookup: () => never } };
  };
  const started = Date.now();
  assert.equal(await findServersWithin(60, 'firma-eksempel.no', [{ exchange: 'mx.firma-eksempel.no', priority: 10 }], hanging), null);
  assert.ok(Date.now() - started < 1000);
  assert.equal(signal?.aborted, true);
});

test('nothing that looks like a login was ever sent', () => {
  assert.ok(received.length > 0);
  for (const line of received) assert.match(line, /^(A1 LOGOUT|QUIT|EHLO mcpemails\.com|STARTTLS)\r\n$/);
});

test('only public addresses are dialled, underscore names included', async () => {
  const at = (...addresses: string[]) => async () => addresses.map((address) => ({ address, family: 4 }));
  const hidden = '_dc-mx.13539f7bd10d.example.com';
  assert.equal(await publicAddress('mail.example.com', at('203.0.114.5')), '203.0.114.5');
  assert.equal(await publicAddress(hidden, at('203.0.114.5')), '203.0.114.5');
  for (const inside of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.1', '100.64.0.1']) {
    for (const name of ['mail.example.com', hidden]) {
      assert.equal(await publicAddress(name, at(inside)), null, `${name} ${inside}`);
      assert.equal(await publicAddress(name, at('203.0.114.5', inside)), null, `${name} public + ${inside}`);
    }
  }
  assert.equal(await publicAddress(hidden, at()), null);
});
