/**
 * Look for a domain's mail servers when nobody names them: no SRV record, no
 * MX we know, not in Mozilla's list. The last step of autodiscover.ts.
 *
 * The domain is typed by a user and the host we return is where the mailbox
 * password goes next, so the rules are about where we connect and what we are
 * willing to put in the form.
 *
 *  1. A known provider. The domain's `imap.` or `autoconfig.` name is a DNS
 *     alias of a provider in our table, and the table has the answer.
 *  2. The mail machines: the addresses behind `mail.`, `imap.` and the MX. A
 *     server counts only when it greets as IMAP (993) and as SMTP (465, or 587
 *     with STARTTLS) under a certificate valid for the name we return. Shared
 *     hosting answers `mail.example.com` with a certificate for its own
 *     `s28.host.net`; that name is used when it is the same machine
 *     (cert-host-alias.ts).
 *  3. `imap.` and `mail.` under the domain the MX host's owner registered, with
 *     the same proof.
 *
 * No name is ever built outside the user's domain or the MX owner's: anyone can
 * register `mail.co.il` and get a valid certificate for it.
 *
 * Measured on 371 domains the lookup had missed, 299 of which someone had
 * connected by typing the servers (2026-12-26):
 *  - those two aliases were right 22 times out of 22. The reverse name of the
 *    MX machine was wrong 10 times out of 21 (it names whoever rents out the
 *    server), and `mail.` is often an alias of webmail, so neither is used;
 *  - the website's machine was wrong whenever it was the only answer, so the
 *    bare domain is only another name for a machine `mail.` or the MX is on;
 *  - port 143 was never the only way in;
 *  - the outgoing server is the incoming one, or `smtp` where it says `imap`;
 *  - autoconfig and autodiscover files found 2 domains nothing else did, so no
 *    HTTP request is sent to a host a user chose.
 *
 * Everything that touches the network is injected (server-finder-node.ts).
 */
import { getDomain } from 'tldts';
import { findCertHostAlias, type CertAliasDeps, type CertNameSource } from '../email/cert-host-alias.ts';
import { CONSUMER_MAIL_DOMAINS, isPublicMailDomain, normalizeDomain, type MxRecord } from './autodiscover.ts';
import { findMailHostPreset, MAIL_HOST_PRESETS } from './host-presets.ts';
import type { SmtpSecurity as MailSecurity } from './imap-presets.ts';
import { mxHintFromRecords } from './mx-hints.ts';

export interface FoundServer {
  host: string;
  port: number;
  security: MailSecurity;
}

export interface FoundServers {
  /** `cname`: DNS names a provider we know. `probe`: the servers answered. */
  source: 'cname' | 'probe';
  imap: FoundServer;
  smtp: FoundServer;
}

/** One question: does this server run here, under this name? */
export interface ProbeTarget extends FoundServer {
  protocol: 'imap' | 'smtp';
  address: string;
}

/**
 * `untrusted`: a server is there, but its certificate does not hold for this
 * name. `cert` is set when the name was the only thing wrong with it.
 */
export type ProbeAnswer = { ok: true } | { ok: false; untrusted: boolean; cert: CertNameSource | null };

export interface ServerFinderDeps {
  /** A public address for the name, through the host guard, or null. */
  address: (host: string) => Promise<string | null>;
  /** One connection to `address`, with the certificate checked against `host`. */
  probe: (target: ProbeTarget) => Promise<ProbeAnswer>;
  alias: CertAliasDeps;
}

const PORTS: Record<'imap' | 'smtp', readonly { port: number; security: MailSecurity }[]> = {
  imap: [{ port: 993, security: 'tls' }],
  smtp: [{ port: 465, security: 'tls' }, { port: 587, security: 'starttls' }],
};

/**
 * Cloudflare publishes `_dc-mx.<id>.example.com` for the machine behind an MX
 * name it also proxies. `mail.` leads to Cloudflare then, so this is the only
 * way to the mail server. It is dialled, never returned.
 */
const CLOUDFLARE_ORIGIN = /^_dc-mx\.[0-9a-f]+\./;

/** How long a better candidate may still take once a worse one has answered. */
const SETTLE_MS = 1000;
/**
 * The same for the DNS answer of a better name. Names on one machine came
 * within a millisecond of each other, so this is for zones that hardly answer.
 */
const DNS_SETTLE_MS = 250;

/** The domain someone registered: `host.co.il` for `mx.host.co.il`, null for `co.il`. */
const ownerDomain = (host: string) => getDomain(host, { allowPrivateDomains: true });

const BIG_MAIL_NAMES = ['gmail', 'googlemail', 'hotmail', 'outlook', 'yahoo', 'icloud'];
const MAILBOX_DOMAINS = [
  ...MAIL_HOST_PRESETS.flatMap((preset) => preset.domains ?? []),
  'live.com', 'msn.com', 'proton.me', 'protonmail.com', 'comcast.net',
];

/** Real domains with mail of their own one character from one in the table (163.com, 188.com, sina.com). */
const NOT_LOOKALIKES = new Set(['263.com', '88.com', 'sika.com']);

/** One letter wrong, extra, missing, or swapped with the next. */
function oneSlip(typed: string, real: string): boolean {
  let i = 0;
  while (i < typed.length && typed[i] === real[i]) i += 1;
  const a = typed.slice(i);
  const b = real.slice(i);
  return a.slice(1) === b.slice(1) || a.slice(1) === b || a === b.slice(1)
    || (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2));
}

/**
 * True one slip away from a mailbox domain we know (`gmial.com`, `aoll.com`),
 * and for the biggest names on any ending (`hotmal.fr`, `gmail.co`). Whoever
 * registered it can run a mail server with a valid certificate, and would be
 * sent a real password. A real domain caught here just gets the empty form.
 */
export function isLookalikeDomain(rawDomain: string): boolean {
  const domain = normalizeDomain(rawDomain);
  if (NOT_LOOKALIKES.has(domain)) return false;
  const name = domain.split('.')[0];
  return MAILBOX_DOMAINS.some((real) => oneSlip(domain, real))
    // On another ending not the first letter: mail.bg and email.it are real.
    || BIG_MAIL_NAMES.some((real) => name.includes(real) || (name[0] === real[0] && oneSlip(name, real)));
}

/** The provider the domain's own DNS names, or null. */
async function knownProvider(domain: string, deps: ServerFinderDeps): Promise<FoundServers | null> {
  const found = await Promise.all(['imap', 'autoconfig'].map(async (label) => {
    const target = await deps.alias.resolveCname(`${label}.${domain}`).catch(() => []);
    return target[0] ? findMailHostPreset({ host: target[0] }) : null;
  }));
  const preset = found.find(Boolean);
  return preset ? {
    source: 'cname',
    imap: { host: preset.imapHost, port: preset.imapPort, security: preset.imapSecurity },
    smtp: { host: preset.smtpHost, port: preset.smtpPort, security: preset.smtpSecurity },
  } : null;
}

/** The best-ranked result, without waiting long for a better one that is slow. */
async function bestOf<T>(work: readonly Promise<T | null>[], settleMs: number): Promise<T | null> {
  const results = work.map((promise) => promise.catch(() => null));
  const late = new Promise<null>((resolve) => {
    for (const result of results) void result.then((value) => value && setTimeout(resolve, settleMs, null));
  });
  for (const result of results) {
    const value = await Promise.race([result, late]);
    if (value) return value;
  }
  return null;
}

/** The server for one protocol on one machine, under `host` or another name it has. */
async function serverAt(
  protocol: 'imap' | 'smtp',
  address: string,
  host: string,
  otherNames: readonly string[],
  deps: ServerFinderDeps,
  settleMs: number,
): Promise<FoundServer | null> {
  for (const { port, security } of PORTS[protocol]) {
    const ask = (name: string) => deps.probe({ protocol, host: name, address, port, security });
    const under = async (name: string | null) => (
      name && isPublicMailDomain(name) && (await ask(name)).ok ? { host: name, port, security } : null
    );
    const first = await ask(host);
    if (first.ok) return isPublicMailDomain(host) ? { host, port, security } : null;
    // Another name only helps when a server is there and the name was the problem.
    if (!first.untrusted) continue;
    const found = await bestOf([
      // Asked themselves: a machine can hold a certificate for each name.
      ...otherNames.map(async (name) => (name !== host && (await deps.address(name)) === address ? under(name) : null)),
      first.cert ? findCertHostAlias({ host, address, cert: first.cert }, deps.alias).then(under) : Promise.resolve(null),
    ], settleMs);
    if (found) return found;
  }
  return null;
}

/** The outgoing server that goes with an incoming one. */
async function outgoingFor(imapHost: string, domain: string, deps: ServerFinderDeps, settleMs: number): Promise<FoundServer | null> {
  const sibling = imapHost.replace(/^imap/, 'smtp');
  // Not from `imapserver.com` to a stranger's `smtpserver.com`.
  const names = [...new Set([...(ownerDomain(sibling) === ownerDomain(imapHost) ? [sibling] : []), imapHost, `smtp.${domain}`])];
  const asked = new Set<string>();
  for (const name of names) {
    const address = await deps.address(name);
    if (!address || asked.has(address)) continue;
    asked.add(address);
    const found = await serverAt('smtp', address, name, names, deps, settleMs);
    if (found) return found;
  }
  return null;
}

/** Both servers for the domain, or null. */
export async function findMailServers(
  rawDomain: string,
  mx: readonly MxRecord[],
  deps: ServerFinderDeps,
  settleMs = SETTLE_MS,
): Promise<FoundServers | null> {
  const domain = normalizeDomain(rawDomain);
  const exchanges = [...mx].sort((a, b) => a.priority - b.priority).map((record) => normalizeDomain(record.exchange)).filter((host) => /[a-z]/.test(host));
  // No MX (or the "." that means "no mail here"): half typed, parked, not set up.
  if (!isPublicMailDomain(domain) || !ownerDomain(domain) || exchanges.length === 0 || isLookalikeDomain(domain)) return null;

  // A security gateway only passes mail on: its machines hold no mailboxes.
  const gateway = mxHintFromRecords(mx) !== null;
  const mxHosts = gateway ? [] : exchanges.filter((host) => isPublicMailDomain(host) || CLOUDFLARE_ORIGIN.test(host)).slice(0, 2);
  const names = [`mail.${domain}`, `imap.${domain}`, ...mxHosts];
  const base = mxHosts[0] ? ownerDomain(mxHosts[0]) : null;
  const hostNames = base && base !== domain && !CONSUMER_MAIL_DOMAINS.has(base) ? [`imap.${base}`, `mail.${base}`] : [];
  const everyName = [...names, domain, ...hostNames];

  // Every name is followed at once, and a machine with two names asked once:
  // under the better one, not the one whose DNS answer came first.
  const asked = new Set<string>();
  const follow = async (name: string, rank: number, all: readonly string[]): Promise<FoundServers | null> => {
    const address = await deps.address(name);
    if (!address) return null;
    const better = await Promise.all(all.slice(0, rank).map((host) => Promise.race([
      deps.address(host),
      new Promise<null>((resolve) => { setTimeout(resolve, DNS_SETTLE_MS, null); }),
    ])));
    if (better.includes(address) || asked.has(address)) return null;
    asked.add(address);
    const imap = await serverAt('imap', address, name, everyName, deps, settleMs);
    const smtp = imap ? await outgoingFor(imap.host, domain, deps, settleMs) : null;
    return imap && smtp ? { source: 'probe', imap, smtp } : null;
  };

  return await bestOf([knownProvider(domain, deps), ...names.map(follow)], settleMs)
    ?? bestOf(hostNames.map(follow), settleMs);
}
