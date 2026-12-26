import * as net from 'net';
import { certFromNameMismatch, certNameMessage, type CertNameSource } from './cert-host-alias.ts';
import * as tls from 'tls';
import { sanitizeAuthDiagnostic } from './connection-config.ts';
import { legacyTlsOptions } from './legacy-tls.ts';
import { SIGN_IN_EXTRA_MS, timedOutAtSignIn } from './transport-autodetect.ts';
import {
  chooseImapPasswordMechanism,
  shouldRetryPlainWithLogin,
  cramMd5Response,
  imapLoginArgument,
  parseImapCapabilities,
  type ImapPasswordMechanism,
  saslPlainToken,
} from './imap-auth.ts';

export const IMAP_VALIDATION_TIMEOUT_MS = 10_000;
export type MailSecurity = 'tls' | 'starttls';
export type ConnectionPhase = 'tcp' | 'tls' | 'greeting' | 'authentication';
export type ImapValidationErrorCode =
  | 'AUTH_FAILED'
  | 'CONNECTION_REFUSED'
  | 'CONNECTION_TIMEOUT'
  | 'HOST_NOT_FOUND'
  | 'TLS_HANDSHAKE_FAILED'
  | 'TLS_DH_KEY_TOO_SMALL'
  | 'IMAP_PROTOCOL_ERROR';

export type ImapValidationResult =
  | { ok: true; phase: 'authentication' }
  | {
      ok: false;
      code: ImapValidationErrorCode;
      message: string;
      phase: ConnectionPhase;
      /**
       * Sanitized, bounded server rejection text (see `sanitizeAuthDiagnostic`).
       * Present only for AUTH_FAILED, where the server actually answered; never
       * contains the credential or the address, and is safe to persist.
       */
      detail?: string;
      /**
       * The certificate the server presented, when the only problem was that it
       * names a different host (see cert-host-alias.ts). Public data.
       */
      cert?: CertNameSource;
    };

export interface ImapCredential {
  host: string;
  port: number;
  email: string;
  username?: string;
  password: string;
  /** Defaults to implicit TLS so every existing preset keeps its behavior. */
  security?: MailSecurity;
  /**
   * Overrides the default socket timeout. Transport autodetection gives its
   * first attempt the full budget and its guesses less, because a guess only
   * runs after something already failed and the user is waiting on it.
   */
  timeoutMs?: number;
  /**
   * The IP address to actually dial, as approved by `guardMailHost`.
   *
   * Anti-SSRF, and specifically anti-DNS-rebinding: the guard resolved `host`
   * and checked every address it got back, but handing the NAME to
   * `net.connect` here would resolve it a SECOND time, and a hostile resolver
   * only has to answer the first lookup with a public address and the second
   * with 127.0.0.1. Dialling the address the guard approved closes that window.
   * `host` is still used verbatim as the TLS servername, so certificate
   * validation is unchanged: the certificate must match the name the user
   * typed, not the address we resolved it to.
   *
   * Optional so nothing breaks if a caller forgets, but every route that takes
   * a host from a request MUST set it.
   */
  pinnedAddress?: string;
  /**
   * Opens the TCP leg somewhere other than a direct dial: an already-connected
   * tunnel to `host:port` (see mail-relay.ts). Implicit TLS only. TLS is still
   * negotiated here, against `host`, so whatever carries the tunnel sees
   * ciphertext and certificate validation is unchanged.
   */
  tunnel?: () => Promise<net.Socket>;
}

/**
 * Disclosure text, one sentence per failure. The client leads with its own
 * short localised headline keyed off the code and folds this in behind "What to
 * check", so each entry's job is to name the next thing to do, not to restate
 * the headline.
 *
 * These used to be one guess about credentials shown for every failure ("some
 * hosts need a separate login username… providers with 2-step verification need
 * an app password"), printed even when the real problem was that we never
 * reached the server at all. Each code now says what actually happened. The
 * transport codes also account for the retries: by the time one of them reaches
 * a user, the standard alternatives have already been tried, so telling them to
 * change the port would be telling them to repeat work we just did.
 */
export const IMAP_VALIDATION_MESSAGES: Record<ImapValidationErrorCode, string> = {
  // The one failure where the transport is known-good: the server spoke IMAP
  // and turned the login down. So this is the only message that talks about
  // credentials, and it is honest that the connection itself worked.
  AUTH_FAILED: 'The server accepted the connection and rejected the login. If your provider uses 2-step verification, it needs an app password rather than your normal one. A few hosts also issue a separate login username.',
  CONNECTION_REFUSED: 'Nothing is listening for mail on that server. Check the host name against the settings your provider published.',
  CONNECTION_TIMEOUT: 'The server never answered, on any of the standard mail ports. That usually means the host name is wrong, or a firewall is blocking the connection.',
  HOST_NOT_FOUND: 'That server name does not exist. Check it for a typo: it is the mail host from your provider, which is often different from your website address.',
  TLS_DH_KEY_TOO_SMALL: 'The IMAP server uses a weak Diffie-Hellman key. Ask your provider to update its TLS settings.',
  TLS_HANDSHAKE_FAILED: 'The server would not start an encrypted session on any standard mail port. If your provider gave you a non-standard port, enter it in the IMAP port field.',
  IMAP_PROTOCOL_ERROR: 'The server answered with something that is not IMAP. Check that the host is the IMAP host rather than a webmail or website address.',
};

/** CONNECTION_TIMEOUT, when the server already had the password (timedOutAtSignIn). */
export const SIGN_IN_TIMEOUT_MESSAGE =
  'The mail server did not finish the sign-in in time. Some servers do that after a wrong password. Check it and try again in a few minutes.';

function readLine(socket: net.Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const newline = buffer.indexOf('\r\n');
      if (newline >= 0) { cleanup(); resolve(buffer.slice(0, newline)); }
    };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error('Socket closed before a complete response.')); };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

interface TaggedResponse {
  status: 'OK' | 'NO' | 'BAD';
  /** Everything after the status word, e.g. "[AUTHENTICATIONFAILED] invalid credentials". */
  text: string;
  /** Untagged lines seen before the tagged completion (e.g. "* CAPABILITY ..."). */
  untagged: string[];
}

function readTaggedResponse(socket: net.Socket, tag: string): Promise<TaggedResponse> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const untagged: string[] = [];
    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let newline = buffer.indexOf('\r\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        const match = new RegExp(`^${tag} (OK|NO|BAD)(?: |$)`, 'i').exec(line);
        if (match) {
          cleanup();
          resolve({
            status: match[1].toUpperCase() as 'OK' | 'NO' | 'BAD',
            text: line.slice(match[0].length).trim(),
            untagged,
          });
          return;
        }
        if (line.startsWith('* ')) untagged.push(line);
        newline = buffer.indexOf('\r\n');
      }
    };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error('Socket closed before a tagged response.')); };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

/**
 * Perform SASL PLAIN, tolerating servers that do not implement RFC 4959.
 *
 * RFC 4959 (SASL-IR) lets the base64 initial response ride along on the
 * AUTHENTICATE line, and iCloud, Yahoo and Zoho all accept that form. Yandex
 * does not advertise SASL-IR and answers the inline form with a tagged
 * `BAD AUTHENTICATE Command syntax error`, a rejection of the *command*, not
 * of the credentials, which made every Yandex connection fail identically no
 * matter what the user typed.
 *
 * A `BAD` therefore means "this server wants the RFC 3501 two-step form", so the
 * exchange is retried on the same connection: send `AUTHENTICATE PLAIN`, wait
 * for the continuation, then send the token on its own line. A `NO` is a genuine
 * credential rejection and is never retried.
 *
 * A server that does not implement SASL-IR may instead ignore the inline
 * response and answer with a "+" continuation, then wait for it on its own
 * line. SurgeMail 8.2 does this (probed 2026-11-24 with a made-up account: no
 * answer in 30s to the inline form, a tagged NO in 0.5s to the two-step one).
 * Reading only for the tagged line turned that wait into a timeout, so a "+"
 * is answered with the same token.
 */
async function authenticatePlain(
  socket: net.Socket,
  username: string,
  password: string
): Promise<TaggedResponse & { token: string }> {
  const token = saslPlainToken(username, password);

  await socketWrite(socket, `A0001 AUTHENTICATE PLAIN ${token}\r\n`);
  const first = await readContinuationOrTagged(socket, 'A0001');
  if ('continuation' in first) {
    await socketWrite(socket, `${token}\r\n`);
    return { ...(await readTaggedResponse(socket, 'A0001')), token };
  }
  const inline = first;
  if (inline.status !== 'BAD') return { ...inline, token };

  await socketWrite(socket, 'A0002 AUTHENTICATE PLAIN\r\n');
  // A server that does not offer PLAIN at all answers the bare form with a
  // tagged NO instead of "+". Coremail does ("A0002 NO AUTHENTICATE Not support
  // mechanism", imap.lzu.edu.cn, 2026-12-09); waiting only for "+" hung until
  // the socket timeout and was reported as CONNECTION_TIMEOUT. Returning the
  // refusal lets the caller fall back to LOGIN on the same connection.
  const second = await readContinuationOrTagged(socket, 'A0002');
  if (!('continuation' in second)) return { ...second, token };
  await socketWrite(socket, `${token}\r\n`);
  return { ...(await readTaggedResponse(socket, 'A0002')), token };
}

/**
 * Wait for either a continuation ("+ ...") or the tagged completion of `tag`,
 * whichever comes first. A server that refuses a mechanism or a literal answers
 * with the tagged NO/BAD instead of the "+", and waiting only for the "+" would
 * turn that refusal into a timeout.
 */
function readContinuationOrTagged(
  socket: net.Socket,
  tag: string
): Promise<{ continuation: string } | TaggedResponse> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let newline = buffer.indexOf('\r\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        if (line.startsWith('+')) { cleanup(); resolve({ continuation: line }); return; }
        const match = new RegExp(`^${tag} (OK|NO|BAD)(?: |$)`, 'i').exec(line);
        if (match) {
          cleanup();
          resolve({
            status: match[1].toUpperCase() as 'OK' | 'NO' | 'BAD',
            text: line.slice(match[0].length).trim(),
            untagged: [],
          });
          return;
        }
        newline = buffer.indexOf('\r\n');
      }
    };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error('Socket closed before a continuation.')); };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

/**
 * The RFC 3501 LOGIN command, for servers that advertise mechanisms but not
 * PLAIN (EarthLink, online.no, 163.com, aliyun.com; see imap-auth.ts). Each
 * argument is a quoted string, or a synchronizing literal when it is not
 * printable ASCII. The command line carries the password, so it is never
 * logged, and a server that echoes it is covered by the caller's redaction.
 */
async function authenticateLogin(
  socket: net.Socket,
  username: string,
  password: string
): Promise<TaggedResponse & { token: string }> {
  const tag = 'L0001';
  let pending = `${tag} LOGIN`;
  for (const value of [username, password]) {
    const arg = imapLoginArgument(value);
    if (arg.kind === 'quoted') {
      pending += ` ${arg.text}`;
      continue;
    }
    await socketWrite(socket, `${pending} {${arg.bytes.length}}\r\n`);
    pending = '';
    const reply = await readContinuationOrTagged(socket, tag);
    if (!('continuation' in reply)) return { ...reply, token: '' };
    await socketWrite(socket, Buffer.from(arg.bytes));
  }
  await socketWrite(socket, `${pending}\r\n`);
  return { ...(await readTaggedResponse(socket, tag)), token: '' };
}

/**
 * SASL CRAM-MD5 (RFC 2195), used only when the server disables LOGIN and
 * offers CRAM-MD5. The password never crosses the wire; the response is the
 * username and an HMAC-MD5 digest of the server's challenge.
 */
async function authenticateCramMd5(
  socket: net.Socket,
  username: string,
  password: string
): Promise<TaggedResponse & { token: string }> {
  const tag = 'M0001';
  await socketWrite(socket, `${tag} AUTHENTICATE CRAM-MD5\r\n`);
  const reply = await readContinuationOrTagged(socket, tag);
  if (!('continuation' in reply)) return { ...reply, token: '' };
  const token = cramMd5Response(username, password, reply.continuation);
  await socketWrite(socket, `${token}\r\n`);
  return { ...(await readTaggedResponse(socket, tag)), token };
}

/**
 * The server's capabilities, from the greeting when it carries them (skipping
 * a round trip) and otherwise from a CAPABILITY command. Null when the server
 * will not say, which the chooser reads as "use PLAIN, as always".
 */
async function readCapabilities(socket: net.Socket, greeting: string | null): Promise<Set<string> | null> {
  const fromGreeting = greeting ? parseImapCapabilities([greeting]) : null;
  if (fromGreeting) return fromGreeting;
  await socketWrite(socket, 'C0001 CAPABILITY\r\n');
  const reply = await readTaggedResponse(socket, 'C0001');
  if (reply.status !== 'OK') return null;
  return parseImapCapabilities([...reply.untagged, reply.text]);
}

/**
 * Read the server's capabilities, pick the password mechanism, and run it.
 * `greeting` is the greeting line when its [CAPABILITY] code may be trusted
 * (implicit TLS), else null. Exported for its transcript tests; the socket may
 * be any duplex stream already past TLS.
 */
export async function authenticateImapPassword(
  socket: net.Socket,
  greeting: string | null,
  username: string,
  password: string
): Promise<TaggedResponse & { token: string; mechanism: ImapPasswordMechanism }> {
  const caps = await readCapabilities(socket, greeting);
  const mechanism = chooseImapPasswordMechanism(caps);
  const result = mechanism === 'LOGIN'
    ? await authenticateLogin(socket, username, password)
    : mechanism === 'CRAM-MD5'
      ? await authenticateCramMd5(socket, username, password)
      : await authenticatePlain(socket, username, password);
  // A PLAIN refused as a mechanism (T-Online) never reached the password
  // check: LOGIN on the same connection is the first real one.
  if (mechanism === 'PLAIN' && shouldRetryPlainWithLogin(caps, result.status, result.text)) {
    return { ...(await authenticateLogin(socket, username, password)), mechanism: 'LOGIN' };
  }
  return { ...result, mechanism };
}

function socketWrite(socket: net.Socket, data: string | Uint8Array): Promise<void> {
  return new Promise((resolve) => { socket.write(data, () => resolve()); });
}

function connectTcp(host: string, port: number, onSocket: (socket: net.Socket) => void): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    // `host` is already the pinned address when the caller supplied one; see
    // ImapCredential.pinnedAddress.
    const socket = net.connect({ host, port });
    onSocket(socket);
    socket.once('connect', () => { socket.removeListener('error', reject); resolve(socket); });
    socket.once('error', reject);
  });
}

function connectTls(host: string, port: number, servername: string, onSocket: (socket: net.Socket) => void): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    // `host` is the address dialled, `servername` the name the certificate must
    // match. Splitting them is what lets the pinned address be an IP without
    // weakening certificate validation: Node's checkServerIdentity prefers
    // `servername` over `host`.
    // legacyTlsOptions is empty except for docomo's exact hosts (legacy-tls.ts).
    const socket = tls.connect({ host, port, servername, rejectUnauthorized: true, ...legacyTlsOptions(servername) });
    onSocket(socket);
    socket.once('secureConnect', () => { socket.removeListener('error', reject); resolve(socket); });
    socket.once('error', reject);
  });
}

function upgradeTls(host: string, plain: net.Socket, onSocket: (socket: net.Socket) => void): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ socket: plain, servername: host, rejectUnauthorized: true, ...legacyTlsOptions(host) });
    onSocket(socket);
    socket.once('secureConnect', () => { socket.removeListener('error', reject); resolve(socket); });
    socket.once('error', reject);
  });
}

export async function validateImapCredential(cred: ImapCredential): Promise<ImapValidationResult> {
  let activeSocket: net.Socket | null = null;
  let phase: ConnectionPhase = 'tcp';
  let timeoutHandle: NodeJS.Timeout | undefined;
  const timeout = new Promise<ImapValidationResult>((resolve) => {
    const giveUp = () => {
      activeSocket?.destroy();
      const failure = { ok: false, code: 'CONNECTION_TIMEOUT', phase } as const;
      resolve({ ...failure, message: timedOutAtSignIn(failure) ? SIGN_IN_TIMEOUT_MESSAGE : IMAP_VALIDATION_MESSAGES.CONNECTION_TIMEOUT });
    };
    timeoutHandle = setTimeout(() => {
      if (phase === 'authentication') timeoutHandle = setTimeout(giveUp, SIGN_IN_EXTRA_MS);
      else giveUp();
    }, cred.timeoutMs ?? IMAP_VALIDATION_TIMEOUT_MS);
  });

  const attempt = (async (): Promise<ImapValidationResult> => {
    try {
      const security = cred.security ?? 'tls';
      // The address to dial. Falls back to the name only when no guard ran.
      const dialHost = cred.pinnedAddress || cred.host;
      let socket: net.Socket;
      // The greeting's [CAPABILITY] is only usable on implicit TLS: after
      // STARTTLS the pre-TLS list must be discarded (RFC 3501 6.2.1).
      let greeting: string | null = null;
      if (security === 'tls') {
        phase = 'tls';
        if (cred.tunnel) {
          const plain = await cred.tunnel();
          activeSocket = plain;
          socket = await upgradeTls(cred.host, plain, (value) => { activeSocket = value; });
        } else {
          socket = await connectTls(dialHost, cred.port, cred.host, (value) => { activeSocket = value; });
        }
        phase = 'greeting';
        greeting = await readLine(socket);
        if (!greeting.startsWith('* OK')) {
          return { ok: false, code: 'IMAP_PROTOCOL_ERROR', message: IMAP_VALIDATION_MESSAGES.IMAP_PROTOCOL_ERROR, phase };
        }
      } else {
        phase = 'tcp';
        socket = await connectTcp(dialHost, cred.port, (value) => { activeSocket = value; });
        phase = 'greeting';
        if (!(await readLine(socket)).startsWith('* OK')) {
          return { ok: false, code: 'IMAP_PROTOCOL_ERROR', message: IMAP_VALIDATION_MESSAGES.IMAP_PROTOCOL_ERROR, phase };
        }
        socket.write('A0000 STARTTLS\r\n');
        phase = 'tls';
        if ((await readTaggedResponse(socket, 'A0000')).status !== 'OK') {
          return { ok: false, code: 'TLS_HANDSHAKE_FAILED', message: IMAP_VALIDATION_MESSAGES.TLS_HANDSHAKE_FAILED, phase };
        }
        socket = await upgradeTls(cred.host, socket, (value) => { activeSocket = value; });
      }

      phase = 'authentication';
      const username = cred.username || cred.email;
      const auth = await authenticateImapPassword(socket, greeting, username, cred.password);
      if (auth.status !== 'OK') {
        return {
          ok: false,
          code: 'AUTH_FAILED',
          message: IMAP_VALIDATION_MESSAGES.AUTH_FAILED,
          phase,
          // The SASL token must be listed: it encodes the username and password
          // together, and a server echoing the rejected command would otherwise
          // persist the credential in reversible form.
          detail: sanitizeAuthDiagnostic(auth.status, auth.text, [
            auth.token,
            username,
            cred.email,
            cred.password,
          ]),
        };
      }
      socket.write('A0003 LOGOUT\r\n');
      return { ok: true, phase: 'authentication' };
    } catch (caught) {
      const error = caught as NodeJS.ErrnoException;
      if (error.code === 'ECONNREFUSED') return { ok: false, code: 'CONNECTION_REFUSED', message: IMAP_VALIDATION_MESSAGES.CONNECTION_REFUSED, phase };
      // A name that does not resolve fails identically on every port, so it is
      // separated from the generic protocol error: it must not be retried, and
      // "that server name does not exist" is the only useful thing to say.
      if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') return { ok: false, code: 'HOST_NOT_FOUND', message: IMAP_VALIDATION_MESSAGES.HOST_NOT_FOUND, phase };
      if (phase === 'tls' && error.code === 'ERR_SSL_DH_KEY_TOO_SMALL') {
        return { ok: false, code: 'TLS_DH_KEY_TOO_SMALL', message: IMAP_VALIDATION_MESSAGES.TLS_DH_KEY_TOO_SMALL, phase };
      }
      const tlsError = phase === 'tls' || error.code?.startsWith('ERR_TLS') || error.code?.includes('CERT');
      // A certificate for another name: the server is fine, the name typed is
      // an alias. The route can retry with the certificate's name.
      const cert = certFromNameMismatch(caught);
      if (cert) return { ok: false, code: 'TLS_HANDSHAKE_FAILED', message: certNameMessage(cred.host, cert), phase: 'tls', cert };
      return tlsError
        ? { ok: false, code: 'TLS_HANDSHAKE_FAILED', message: IMAP_VALIDATION_MESSAGES.TLS_HANDSHAKE_FAILED, phase }
        : { ok: false, code: 'IMAP_PROTOCOL_ERROR', message: IMAP_VALIDATION_MESSAGES.IMAP_PROTOCOL_ERROR, phase };
    }
  })();

  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (activeSocket) (activeSocket as net.Socket).destroy();
  }
}
