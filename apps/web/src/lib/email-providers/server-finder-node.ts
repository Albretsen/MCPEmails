/**
 * The network half of server-finder.ts: DNS, and one short connection per
 * question. Nothing is sent but a goodbye, never a login.
 *
 * Every name goes through the host guard, and the address it approved is the
 * one dialled (rule 3 in host-guard.ts).
 */
import { Resolver } from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { certFromNameMismatch } from '../email/cert-host-alias.ts';
import { guardMailHost, type HostLookup } from '../email/host-guard.ts';
import { legacyTlsOptions } from '../email/legacy-tls.ts';
import type { MxRecord } from './autodiscover.ts';
import { findMailServers, type FoundServers, type ProbeAnswer, type ProbeTarget, type ServerFinderDeps } from './server-finder.ts';

/** Time for one lost packet to be sent again; a firewall never answers. */
const CONNECT_TIMEOUT_MS = 1500;
const PROBE_TIMEOUT_MS = 4000;
/** Names are asked for all at once, so one slow name server costs this much. */
const DNS_TIMEOUT_MS = 1500;

const NO: ProbeAnswer = { ok: false, untrusted: false, cert: null };

/**
 * A server was there and its certificate ended it. Node's codes for that have
 * an underscore (CERT_HAS_EXPIRED, ERR_SSL_...), the network's do not (ECONNREFUSED).
 */
const isCertificateError = (error: unknown) => String((error as { code?: string } | null)?.code ?? '').includes('_');

/** The server's next complete reply; SMTP's may run over several lines. */
function readReply(socket: net.Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    const stop = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onData = (chunk: Buffer) => {
      text += chunk.toString('latin1');
      if (text.length > 8192) { stop(); reject(new Error('reply_too_long')); return; }
      if (!text.endsWith('\n')) return;
      const last = text.trimEnd().split('\n').pop() ?? '';
      if (/^\d{3}-/.test(last)) return;
      stop();
      resolve(text);
    };
    const onError = (error: Error) => { stop(); reject(error); };
    const onClose = () => { stop(); reject(new Error('closed')); };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

/** One connection: a valid certificate for `host`, then the right greeting. */
export async function probeMailServer(
  { protocol, host, address, port, security }: ProbeTarget,
  { signal, ca, connectMs = CONNECT_TIMEOUT_MS, probeMs = PROBE_TIMEOUT_MS }: { signal?: AbortSignal; ca?: string; connectMs?: number; probeMs?: number } = {},
): Promise<ProbeAnswer> {
  // Only the newest socket is ever closed: the encrypted one owns the plain one
  // under it, and destroying both crashes Node 24 (SIGSEGV in TLSWrap).
  let current: net.Socket | null = null;
  const close = () => { current?.destroy(); };
  const timers = [setTimeout(close, probeMs)];
  signal?.addEventListener('abort', close, { once: true });

  const opened = <S extends net.Socket>(socket: S, event: 'connect' | 'secureConnect'): Promise<S> => new Promise((resolve, reject) => {
    current = socket;
    // `close` settles it when we destroyed the socket ourselves.
    socket.on('error', reject);
    socket.once('close', () => reject(new Error('closed')));
    socket.once(event, () => resolve(socket));
    timers.push(setTimeout(() => { if (socket.connecting) socket.destroy(); }, connectMs));
  });
  const secure = { servername: host, rejectUnauthorized: true, ca, ...legacyTlsOptions(host) };

  try {
    if (signal?.aborted) return NO;
    if (security === 'tls') {
      const socket = await opened(tls.connect({ host: address, port, ...secure }), 'secureConnect');
      const greeting = await readReply(socket);
      socket.write(protocol === 'imap' ? 'A1 LOGOUT\r\n' : 'QUIT\r\n');
      return (protocol === 'imap' ? /^\* (OK|PREAUTH)\b/i : /^220[ -]/).test(greeting) ? { ok: true } : NO;
    }
    const plain = await opened(net.connect({ host: address, port }), 'connect');
    if (!/^220[ -]/.test(await readReply(plain))) return NO;
    plain.write('EHLO mcpemails.com\r\n');
    if (!/^250[ -]/.test(await readReply(plain))) return NO;
    plain.write('STARTTLS\r\n');
    if (!/^220[ -]/.test(await readReply(plain))) return NO;
    await opened(tls.connect({ socket: plain, ...secure }), 'secureConnect');
    return { ok: true };
  } catch (error) {
    return { ok: false, untrusted: isCertificateError(error), cert: certFromNameMismatch(error) };
  } finally {
    timers.forEach(clearTimeout);
    signal?.removeEventListener('abort', close);
    close();
  }
}

/** The address to dial for a name, or null when it is not on the public internet. */
export async function publicAddress(host: string, lookup: HostLookup): Promise<string | null> {
  // The guard refuses every name with an underscore, which the finder allows in
  // one kind of MX name. Each address of such a name is then guarded itself.
  const targets = host.startsWith('_') ? (await lookup(host)).map((entry) => entry.address) : [host];
  const answers = await Promise.all(targets.map((target) => guardMailHost(target, { protocol: 'imap', port: 993, lookup })));
  const [first] = answers;
  return first?.ok && answers.every((answer) => answer.ok) ? first.address : null;
}

/** One lookup, answered inside `budgetMs`. Whatever is still open is then closed. */
export async function findServersWithin(
  budgetMs: number,
  domain: string,
  mx: readonly MxRecord[],
  depsFor: (signal: AbortSignal) => ServerFinderDeps = serverFinderDeps,
): Promise<FoundServers | null> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, budgetMs, null); });
  try {
    return await Promise.race([findMailServers(domain, mx, depsFor(abort.signal)), late]);
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

/** Dependencies for one lookup. Abort `signal` to drop what is still open. */
export function serverFinderDeps(signal?: AbortSignal): ServerFinderDeps {
  const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
  const inTime = <T>(question: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dns_timeout')), DNS_TIMEOUT_MS);
    question.then(resolve, reject).finally(() => clearTimeout(timer));
  });
  const ipv4 = async (host: string) => (await inTime(resolver.resolve4(host))).map((address) => ({ address, family: 4 }));
  const addresses = new Map<string, Promise<string | null>>();
  return {
    address: (host) => {
      let known = addresses.get(host);
      if (!known) {
        known = publicAddress(host, ipv4).catch(() => null);
        addresses.set(host, known);
      }
      return known;
    },
    probe: (target) => probeMailServer(target, { signal }),
    alias: {
      resolveCname: (host) => inTime(resolver.resolveCname(host)),
      reverse: (address) => inTime(resolver.reverse(address)),
      lookup: async (host) => (await ipv4(host)).map((entry) => entry.address),
    },
  };
}
