import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chooseImapPasswordMechanism,
  cramMd5Response,
  imapLoginArgument,
  parseImapCapabilities,
  saslPlainToken,
  shouldRetryPlainWithLogin,
} from './imap-auth.ts';
import { authenticateImapPassword } from './validate-imap.ts';

// The exhaustive suite (RFC 1321 / 2104 / 2195 vectors, the mechanism rule,
// redaction, and wire transcripts through the edge client) lives with the edge
// function's copy in supabase/functions/mcp-server/imap-auth.test.ts. What is
// checked here is (a) that this copy agrees on the cases that matter, (b) that
// the copies have not drifted, and (c) that the connect-time validator puts the
// rule on the wire, against a scripted server.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EDGE_COPY = path.resolve(HERE, '../../../../../supabase/functions/mcp-server/imap-auth.ts');

const EARTHLINK_CAPS =
  '* CAPABILITY IMAP4 IMAP4rev1 QUOTA LITERAL+ UIDPLUS NO_ATOMIC_RENAME UNSELECT SORT X-Move X-Count THREAD=ORDEREDSUBJECT THREAD=REFERENCES AUTH=CRAM-MD5 AUTH=EL-TAC AUTH=EL-VOICE STARTTLS ID CHILDREN';
const RFC2195_CHALLENGE = '+ PDE4OTYuNjk3MTcwOTUyQHBvc3RvZmZpY2UucmVzdG9uLm1jaS5uZXQ+';
const RFC2195_RESPONSE = 'dGltIGI5MTNhNjAyYzdlZGE3YTQ5NWI0ZTZlNzMzNGQzODkw';

test('CRAM-MD5 reproduces the RFC 2195 example', () => {
  assert.equal(cramMd5Response('tim', 'tanstaaftanstaaf', RFC2195_CHALLENGE), RFC2195_RESPONSE);
});

test('the mechanism rule: PLAIN wherever it is today, LOGIN where PLAIN cannot work', () => {
  const choose = (line: string | null) =>
    chooseImapPasswordMechanism(line === null ? null : parseImapCapabilities([line]));
  assert.equal(choose(null), 'PLAIN');
  assert.equal(choose('* CAPABILITY IMAP4rev1 ID'), 'PLAIN');
  assert.equal(choose('* OK [CAPABILITY IMAP4rev1 SASL-IR AUTH=PLAIN] ready'), 'PLAIN');
  assert.equal(choose(EARTHLINK_CAPS), 'LOGIN');
  assert.equal(choose('* CAPABILITY IMAP4rev1 LOGINDISABLED AUTH=CRAM-MD5'), 'CRAM-MD5');
  assert.deepEqual(imapLoginArgument('a"b'), { kind: 'quoted', text: '"a\\"b"' });
});

test('the two copies of the IMAP auth module agree', () => {
  // Same arrangement as utf7.ts: the edge function cannot import from here, so
  // the code is duplicated and this fails the build when the copies drift.
  const ANCHOR = 'export type ImapPasswordMechanism =';
  const bodies = [path.join(HERE, 'imap-auth.ts'), EDGE_COPY].map((file) => {
    const source = fs.readFileSync(file, 'utf8');
    const at = source.indexOf(ANCHOR);
    assert.notEqual(at, -1, `${file} no longer contains "${ANCHOR}"`);
    return source.slice(at);
  });
  assert.equal(bodies[0], bodies[1], 'the web and edge copies of imap-auth.ts have drifted; make them identical again');
});

/**
 * Run `authenticateImapPassword` against a one-connection fake server on
 * localhost. `respond` gets each line the client sends (without CRLF) and
 * returns what the server writes back, if anything.
 */
async function transcript(
  greeting: string | null,
  username: string,
  password: string,
  respond: (line: string) => string | undefined
) {
  const received: string[] = [];
  const server = net.createServer((conn) => {
    let buffer = '';
    conn.on('data', (chunk) => {
      buffer += chunk.toString('latin1');
      let at = buffer.indexOf('\r\n');
      while (at >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        received.push(line);
        const reply = respond(line);
        if (reply) conn.write(reply);
        at = buffer.indexOf('\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  const socket = net.connect({ host: '127.0.0.1', port });
  await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
  try {
    const result = await authenticateImapPassword(socket, greeting, username, password);
    return { result, received };
  } finally {
    socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('validator on EarthLink: asks CAPABILITY, then sends LOGIN, never AUTHENTICATE', async () => {
  const { result, received } = await transcript(
    '* OK earthlink.net IMAP Service imapd ready',
    'someone@earthlink.net',
    'correct horse',
    (line) => {
      if (line === 'C0001 CAPABILITY') return `${EARTHLINK_CAPS}\r\nC0001 OK Completed\r\n`;
      if (line.startsWith('L0001 LOGIN ')) return 'L0001 NO Login failed Login incorrect\r\n';
      return undefined;
    }
  );
  assert.equal(result.mechanism, 'LOGIN');
  assert.equal(result.status, 'NO');
  assert.equal(result.text, 'Login failed Login incorrect');
  assert.deepEqual(received, ['C0001 CAPABILITY', 'L0001 LOGIN "someone@earthlink.net" "correct horse"']);
});

test('validator LOGIN sends a non-ASCII password as a synchronizing literal', async () => {
  const { result, received } = await transcript(null, 'someone@earthlink.net', 'blåbær', (line) => {
    if (line === 'C0001 CAPABILITY') return `${EARTHLINK_CAPS}\r\nC0001 OK Completed\r\n`;
    if (/\{\d+\}$/.test(line)) return '+ go ahead\r\n';
    if (line === Buffer.from('blåbær', 'utf8').toString('latin1')) return 'L0001 OK LOGIN completed\r\n';
    return undefined;
  });
  assert.equal(result.status, 'OK');
  assert.equal(received[1], 'L0001 LOGIN "someone@earthlink.net" {8}');
});

test('validator keeps PLAIN, byte for byte, when the greeting advertises it (no extra round trip)', async () => {
  const token = Buffer.from('\x00me@example.com\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript(
    '* OK [CAPABILITY IMAP4rev1 SASL-IR AUTH=PLAIN AUTH=LOGIN] Dovecot ready.',
    'me@example.com',
    'pw',
    (line) => (line.startsWith('A0001 ') ? 'A0001 OK Logged in\r\n' : undefined)
  );
  assert.equal(result.mechanism, 'PLAIN');
  assert.equal(result.status, 'OK');
  assert.deepEqual(received, [`A0001 AUTHENTICATE PLAIN ${token}`]);
});

test('validator keeps the PLAIN two-step retry for servers without SASL-IR', async () => {
  const token = Buffer.from('\x00me@yandex.ru\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript(null, 'me@yandex.ru', 'pw', (line) => {
    if (line === 'C0001 CAPABILITY') return '* CAPABILITY IMAP4rev1 AUTH=PLAIN AUTH=XOAUTH2\r\nC0001 OK done\r\n';
    if (line.startsWith('A0001 ')) return 'A0001 BAD AUTHENTICATE Command syntax error\r\n';
    if (line === 'A0002 AUTHENTICATE PLAIN') return '+\r\n';
    if (line === token) return 'A0002 OK Authenticated\r\n';
    return undefined;
  });
  assert.equal(result.status, 'OK');
  assert.deepEqual(received, [
    'C0001 CAPABILITY',
    `A0001 AUTHENTICATE PLAIN ${token}`,
    'A0002 AUTHENTICATE PLAIN',
    token,
  ]);
});

test('validator answers a "+" after an inline PLAIN with the token (SurgeMail, no SASL-IR)', async () => {
  // SurgeMail 8.2 lists no AUTH= and no SASL-IR, ignores the inline token,
  // answers "+ " and waits. Before 2026-11-24 this was a 10s timeout.
  const token = Buffer.from('\x00me@example.lv\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript(null, 'me@example.lv', 'pw', (line) => {
    if (line === 'C0001 CAPABILITY') {
      return '* CAPABILITY IMAP4 IMAP4REV1 NAMESPACE QUOTA UIDPLUS IDLE SORT SPECIAL-USE SURGEMAIL UNAUTHENTICATE\r\nC0001 OK Capability completed\r\n';
    }
    if (line.startsWith('A0001 ')) return '+ \r\n';
    if (line === token) return 'A0001 NO [ALERT] me@example.lv password wrong or not a valid user \r\n';
    return undefined;
  });
  assert.equal(result.mechanism, 'PLAIN');
  assert.equal(result.status, 'NO');
  assert.deepEqual(received, ['C0001 CAPABILITY', `A0001 AUTHENTICATE PLAIN ${token}`, token]);
});

test('validator runs the RFC 2195 CRAM-MD5 transcript when LOGIN is disabled', async () => {
  const { result, received } = await transcript(null, 'tim', 'tanstaaftanstaaf', (line) => {
    if (line === 'C0001 CAPABILITY') return '* CAPABILITY IMAP4rev1 LOGINDISABLED AUTH=CRAM-MD5\r\nC0001 OK done\r\n';
    if (line === 'M0001 AUTHENTICATE CRAM-MD5') return `${RFC2195_CHALLENGE}\r\n`;
    if (line === RFC2195_RESPONSE) return 'M0001 OK CRAM authentication successful\r\n';
    return 'M0001 NO wrong\r\n';
  });
  assert.equal(result.mechanism, 'CRAM-MD5');
  assert.equal(result.status, 'OK');
  assert.equal(result.token, RFC2195_RESPONSE, 'the response is returned so the caller can redact it');
  assert.ok(!received.join('\n').includes('tanstaaf'), 'the password never goes on the wire');
});

// secureimap.t-online.de, probed 2026-11-07 with a made-up account.
const TONLINE_GREETING =
  '* OK [CAPABILITY IMAP4 IMAP4rev1 QUOTA LITERAL+ NAMESPACE UIDPLUS IDLE SORT] IMAP Proxy ready (secureimap.t-online.de)';

test('a PLAIN refused as a mechanism retries with LOGIN; a credential verdict does not', () => {
  const none = parseImapCapabilities([TONLINE_GREETING]);
  assert.equal(shouldRetryPlainWithLogin(none, 'NO', 'Authentication mechanism not supported'), true);
  assert.equal(shouldRetryPlainWithLogin(none, 'NO', 'AUTHENTICATE does not support PLAIN'), true);
  assert.equal(shouldRetryPlainWithLogin(none, 'BAD', 'Unsupported authentication mechanism'), true);
  assert.equal(shouldRetryPlainWithLogin(none, 'NO', 'Invalid login'), false);
  assert.equal(shouldRetryPlainWithLogin(none, 'NO', '[AUTHENTICATIONFAILED] Authentication failed.'), false);
  assert.equal(shouldRetryPlainWithLogin(none, 'BAD', 'AUTHENTICATE Command syntax error'), false);
  assert.equal(shouldRetryPlainWithLogin(none, 'OK', 'Authentication mechanism not supported'), false);
  assert.equal(
    shouldRetryPlainWithLogin(parseImapCapabilities(['* CAPABILITY IMAP4rev1 LOGINDISABLED']), 'NO', 'Authentication mechanism not supported'),
    false,
  );
});

test('validator on T-Online: PLAIN refused as a mechanism, then LOGIN reaches the real check', async () => {
  const token = Buffer.from('\x00someone@t-online.de\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript(TONLINE_GREETING, 'someone@t-online.de', 'pw', (line) => {
    if (line.startsWith('A0001 ')) return 'A0001 NO Authentication mechanism not supported\r\n';
    if (line.startsWith('L0001 LOGIN ')) return 'L0001 OK LOGIN completed\r\n';
    return undefined;
  });
  assert.equal(result.mechanism, 'LOGIN');
  assert.equal(result.status, 'OK');
  assert.deepEqual(received, [`A0001 AUTHENTICATE PLAIN ${token}`, 'L0001 LOGIN "someone@t-online.de" "pw"']);
});

// imap.lzu.edu.cn (Coremail), probed 2026-12-09 with a made-up account. No
// AUTH= entries, inline PLAIN is BAD, the bare form is a tagged NO (never "+"),
// and LOGIN on the same connection reaches the real check.
const COREMAIL_GREETING = '* OK Coremail System IMap Server Ready(lzu[a58f494b03414849adef81c47cd4f1fa])';
const COREMAIL_CAPS = '* CAPABILITY IMAP4rev1 XLIST SPECIAL-USE ID LITERAL+ STARTTLS APPENDLIMIT=20971520 UIDPLUS';

test('a Coremail "Not support mechanism" refusal retries with LOGIN', () => {
  const caps = parseImapCapabilities([COREMAIL_CAPS]);
  assert.equal(shouldRetryPlainWithLogin(caps, 'NO', 'AUTHENTICATE Not support mechanism'), true);
  assert.equal(shouldRetryPlainWithLogin(caps, 'NO', 'LOGIN Login error or password error'), false);
});

test('validator on Coremail: the bare PLAIN is refused with a tagged NO, then LOGIN (was a 10s timeout)', async () => {
  const token = Buffer.from('\x00someone@lzu.edu.cn\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript(COREMAIL_GREETING, 'someone@lzu.edu.cn', 'pw', (line) => {
    if (line === 'C0001 CAPABILITY') return `${COREMAIL_CAPS}\r\nC0001 OK CAPABILITY completed\r\n`;
    if (line.startsWith('A0001 ')) return 'A0001 BAD Request not ending with\r\n';
    if (line === 'A0002 AUTHENTICATE PLAIN') return 'A0002 NO AUTHENTICATE Not support mechanism\r\n';
    if (line.startsWith('L0001 LOGIN ')) return 'L0001 OK LOGIN completed\r\n';
    return undefined;
  });
  assert.equal(result.mechanism, 'LOGIN');
  assert.equal(result.status, 'OK');
  assert.deepEqual(received, [
    'C0001 CAPABILITY',
    `A0001 AUTHENTICATE PLAIN ${token}`,
    'A0002 AUTHENTICATE PLAIN',
    'L0001 LOGIN "someone@lzu.edu.cn" "pw"',
  ]);
});

// imap.139.com (China Mobile), probed 2026-12-26 with a made-up account. No
// AUTH= entries, and both forms of PLAIN are BAD as an unknown command.
test('validator on 139.com: both PLAIN forms are BAD "imap command error", then LOGIN', async () => {
  const token = Buffer.from('\x00someone@139.com\x00pw', 'utf8').toString('base64');
  const { result, received } = await transcript('* OK RICHINFO System IMap Server Ready', 'someone@139.com', 'pw', (line) => {
    if (line === 'C0001 CAPABILITY') {
      return '* CAPABILITY IMAP4rev1 XLIST ID RM_MAIL_TYPE UIDPLUS\r\nC0001 OK CAPABILITY completed\r\n';
    }
    if (line.startsWith('A000')) return `${line.slice(0, 5)} BAD errno:1404, imap command error\r\n`;
    if (line.startsWith('L0001 LOGIN ')) return 'L0001 NO LOGIN errno:1424, Invalid credentials(md return:2100001)\r\n';
    return undefined;
  });
  assert.equal(result.mechanism, 'LOGIN');
  assert.equal(result.status, 'NO');
  assert.match(result.text, /Invalid credentials/);
  assert.deepEqual(received, [
    'C0001 CAPABILITY',
    `A0001 AUTHENTICATE PLAIN ${token}`,
    'A0002 AUTHENTICATE PLAIN',
    'L0001 LOGIN "someone@139.com" "pw"',
  ]);
  const caps = parseImapCapabilities(['* CAPABILITY IMAP4rev1 XLIST ID RM_MAIL_TYPE UIDPLUS']);
  assert.equal(shouldRetryPlainWithLogin(caps, 'NO', result.text), false);
});

// imap.nate.com and imap.sina.com, probed 2026-12-26 with a made-up account.
test('validator on Nate and Sina: AUTHENTICATE is an unknown command, then LOGIN reaches the password check', async () => {
  for (const { greeting, email, plain, bare, verdict } of [
    {
      greeting: '* OK [CAPABILITY IMAP4rev1 ID LITERAL+] IMAP4rev1 SEINE IMAP server ready', email: 'someone@nate.com',
      plain: 'NO Command unrecognized IMAP command : AUTHENTICATE', bare: false,
      verdict: 'NO LOGIN fail to authenticate, please contact to administrator',
    },
    {
      greeting: '* OK [CAPABILITY IMAP4rev1 ID] sina imap server ready', email: 'someone@sina.com',
      plain: 'BAD AUTHENTICATE not support', bare: true,
      verdict: 'NO LOGIN authentication error',
    },
  ]) {
    const token = Buffer.from(`\x00${email}\x00pw`, 'utf8').toString('base64');
    const { result, received } = await transcript(greeting, email, 'pw', (line) =>
      line.startsWith('A000') ? `${line.slice(0, 5)} ${plain}\r\n` : line.startsWith('L0001 LOGIN ') ? `L0001 ${verdict}\r\n` : undefined);
    assert.equal(result.mechanism, 'LOGIN', email);
    assert.equal(`${result.status} ${result.text}`, verdict);
    assert.deepEqual(received, [
      `A0001 AUTHENTICATE PLAIN ${token}`,
      ...(bare ? ['A0002 AUTHENTICATE PLAIN'] : []),
      `L0001 LOGIN "${email}" "pw"`,
    ]);
    // Their refusal of the password itself is final.
    assert.equal(shouldRetryPlainWithLogin(parseImapCapabilities([greeting]), result.status, result.text), false);
  }
});

test('validator does not retry a PLAIN the server rejected on the credential', async () => {
  const { result, received } = await transcript(TONLINE_GREETING, 'someone@example.com', 'pw', (line) =>
    line.startsWith('A0001 ') ? 'A0001 NO [AUTHENTICATIONFAILED] Authentication failed.\r\n' : undefined
  );
  assert.equal(result.mechanism, 'PLAIN');
  assert.equal(result.status, 'NO');
  assert.equal(received.length, 1);
});

test('SASL PLAIN carries a non-ASCII password as UTF-8, in validator and dashboard client alike', async () => {
  const password = 'Pa\u00a3\u00e9\u20acword';
  const expected = Buffer.from(`\x00someone@example.com\x00${password}`, 'utf8').toString('base64');
  assert.equal(saslPlainToken('someone@example.com', password), expected);
  const { received } = await transcript(TONLINE_GREETING, 'someone@example.com', password, (line) =>
    line.startsWith('A0001 ') ? 'A0001 OK done\r\n' : undefined
  );
  assert.deepEqual(received, [`A0001 AUTHENTICATE PLAIN ${expected}`]);
  // Every PLAIN login in the web app goes through the one builder.
  for (const file of ['imap.ts', 'validate-imap.ts']) {
    const source = fs.readFileSync(path.join(HERE, file), 'utf8');
    assert.match(source, /saslPlainToken\(username, password\)/, file);
  }
});
