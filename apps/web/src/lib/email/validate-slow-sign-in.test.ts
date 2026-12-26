// A mail server that has the password and goes quiet. Some hold a refusal for
// 20 seconds, which used to be reported as a server that never answered.
import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import { Duplex } from 'node:stream';
import { afterEach, beforeEach, mock, test } from 'node:test';
import tls from 'node:tls';
import { SIGN_IN_EXTRA_MS } from './transport-autodetect.ts';
import { IMAP_VALIDATION_MESSAGES, IMAP_VALIDATION_TIMEOUT_MS, SIGN_IN_TIMEOUT_MESSAGE, validateImapCredential } from './validate-imap.ts';
import { SMTP_TIMEOUT_MESSAGE, SMTP_VALIDATION_TIMEOUT_MS, validateSmtpCredential } from './validate-smtp.ts';

const realConnect = tls.connect;
let server: Duplex;
let received: string[];

/** The other end of tls.connect: greets, then answers what `reply` knows. */
function serve(greeting: string | null, reply: (line: string) => string | undefined = () => undefined) {
  received = [];
  server = new Duplex({
    read() {},
    write(chunk, _encoding, done) {
      for (const line of String(chunk).split('\r\n').filter(Boolean)) {
        received.push(line);
        const answer = reply(line);
        if (answer) server.push(`${answer}\r\n`);
      }
      done();
    },
  });
  tls.connect = (() => {
    setImmediate(() => {
      server.emit('secureConnect');
      if (greeting) server.push(`${greeting}\r\n`);
    });
    return server;
  }) as unknown as typeof tls.connect;
  syncBuiltinESMExports();
}

/** Lets the exchange run: only setTimeout is mocked. */
async function settle() {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => {
  mock.timers.reset();
  tls.connect = realConnect;
  syncBuiltinESMExports();
});

const imap = () => validateImapCredential({ host: 'imap.example.test', port: 993, email: 'user@example.test', password: 'unused' });
const smtp = () => validateSmtpCredential({ host: 'smtp.example.test', port: 465, security: 'tls', email: 'user@example.test', password: 'unused' });

const PROTOCOLS = [
  {
    name: 'IMAP', check: imap, limit: IMAP_VALIDATION_TIMEOUT_MS, silent: IMAP_VALIDATION_MESSAGES.CONNECTION_TIMEOUT,
    greeting: '* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready', reply: () => undefined, refusal: 'A0001 NO [AUTHENTICATIONFAILED] Authentication failed.',
  },
  {
    name: 'SMTP', check: smtp, limit: SMTP_VALIDATION_TIMEOUT_MS, silent: SMTP_TIMEOUT_MESSAGE,
    greeting: '220 ready', reply: (line: string) => (line.startsWith('EHLO') ? '250 AUTH PLAIN' : undefined), refusal: '535 5.7.8 invalid user ID or password',
  },
];

for (const p of PROTOCOLS) {
  test(`${p.name}: a refusal that takes longer than the normal limit is still a refusal`, async () => {
    serve(p.greeting, p.reply);
    const pending = p.check();
    await settle();
    assert.equal(received.filter((line) => /AUTH/.test(line)).length, 1);
    mock.timers.tick(p.limit);
    await settle();
    server.push(`${p.refusal}\r\n`);
    const result = await pending;
    assert.equal(!result.ok && result.code, 'AUTH_FAILED');
  });

  test(`${p.name}: quiet to the end is a slow sign-in, and the password was sent once`, async () => {
    serve(p.greeting, p.reply);
    let result: Awaited<ReturnType<typeof p.check>> | null = null;
    const pending = p.check().then((value) => (result = value));
    await settle();
    mock.timers.tick(p.limit);
    await settle();
    assert.equal(result, null);
    mock.timers.tick(SIGN_IN_EXTRA_MS);
    const { ok, code, phase, message } = (await pending) as { ok: boolean; code: string; phase: string; message: string };
    assert.deepEqual({ ok, code, phase, message }, { ok: false, code: 'CONNECTION_TIMEOUT', phase: 'authentication', message: SIGN_IN_TIMEOUT_MESSAGE });
    assert.equal(received.filter((line) => /AUTH/.test(line)).length, 1);
  });

  test(`${p.name}: a server that never greets gets the normal limit`, async () => {
    serve(null);
    const pending = p.check();
    await settle();
    mock.timers.tick(p.limit);
    const { code, phase, message } = (await pending) as { code: string; phase: string; message: string };
    assert.deepEqual({ code, phase, message }, { code: 'CONNECTION_TIMEOUT', phase: 'greeting', message: p.silent });
  });
}
