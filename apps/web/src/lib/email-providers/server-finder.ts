/**
 * Look for a domain's mail servers when nobody names them: no SRV record, no
 * MX we know, not in Mozilla's list. The last step of autodiscover.ts.
 *
 * The domain is typed by a user and the host we return is where the mailbox
 * password goes next, so the rules are about where we connect and what we are
 * willing to put in the form.
 *
 *  1. A known provider. The domain's `imap.` or `autoconfig.` name is a DNS
 *     alias of a provider in our table. The table has the answer and nothing
 *     is connected to.
 *  2. The mail machines: the addresses behind `mail.`, `imap.` and the MX. A
 *     server counts only when it greets as IMAP (993) and as SMTP (465, or 587
 *     with STARTTLS) under a certificate valid for the name we return. Shared
 *     hosting answers `mail.example.com` with a certificate for its own
 *     `s28.host.net`; that name is used when it is the same machine
 *     (cert-host-alias.ts).
 *  3. `imap.` and `mail.` under the MX host's own domain, with the same proof.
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
import { findCertHostAlias, type CertAliasDeps, type CertNameSource } from '../email/cert-host-alias.ts';
import { isPublicMailDomain, mxBaseDomain, normalizeDomain, type MxRecord } from './autodiscover.ts';
import { findMailHostPreset, type MailHostPreset } from './host-presets.ts';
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

/** `cert` is set when the only problem was the name on a valid certificate. */
export type ProbeAnswer = { ok: true } | { ok: false; cert: CertNameSource | null };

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

const BIG_MAIL_NAMES = ['gmail', 'googlemail', 'hotmail', 'outlook', 'yahoo', 'icloud'];

/**
 * True for `gmial.com`, `hotmal.com` and `gmail.co`: one slip from a mailbox
 * millions have. Whoever registered it can run a mail server with a valid
 * certificate, and would be sent a real Gmail password.
 */
export function isLookalikeDomain(domain: string): boolean {
  const name = normalizeDomain(domain).split('.')[0];
  return BIG_MAIL_NAMES.some((real) => {
    if (name === real) return true;
    let i = 0;
    while (i < name.length && name[i] === real[i]) i += 1;
    const a = name.slice(i);
    const b = real.slice(i);
    if (a.length > 1 && a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2)) return true;
    // Not the first letter: mail.com, email.com and cloud.com are real.
    return i > 0 && (a.slice(1) === b.slice(1) || a.slice(1) === b || a === b.slice(1));
  });
}

function publicNames(names: readonly (string | null | undefined)[]): string[] {
  return [...new Set(names.map(normalizeDomain).filter(isPublicMailDomain))];
}

/** The provider the domain's own DNS names, or null. */
async function knownProvider(domain: string, deps: ServerFinderDeps): Promise<MailHostPreset | null> {
  const found = await Promise.all(['imap', 'autoconfig'].map(async (label) => {
    const target = await deps.alias.resolveCname(`${label}.${domain}`).catch(() => []);
    return target[0] ? findMailHostPreset({ host: target[0] }) : null;
  }));
  return found.find(Boolean) ?? null;
}

/** The server for one protocol on one machine, under the best of its names. */
async function serverAt(protocol: 'imap' | 'smtp', address: string, names: readonly string[], deps: ServerFinderDeps): Promise<FoundServer | null> {
  for (const { port, security } of PORTS[protocol]) {
    for (const host of names) {
      const answer = await deps.probe({ protocol, host, address, port, security });
      if (answer.ok && isPublicMailDomain(host)) return { host, port, security };
      if (answer.ok) break;
      // Another name on this machine only helps when the name was the problem.
      if (!answer.cert) break;
      const alias = await findCertHostAlias({ host, address, cert: answer.cert }, deps.alias);
      if (alias && isPublicMailDomain(alias) && (await deps.probe({ protocol, host: alias, address, port, security })).ok) {
        return { host: alias, port, security };
      }
    }
  }
  return null;
}

/** The names grouped by the machine they are on, in the order given. */
async function machinesOf(names: readonly string[], deps: ServerFinderDeps): Promise<Map<string, string[]>> {
  const addresses = await Promise.all(names.map((name) => deps.address(name)));
  const machines = new Map<string, string[]>();
  names.forEach((name, i) => {
    const address = addresses[i];
    if (address) machines.set(address, [...(machines.get(address) ?? []), name]);
  });
  return machines;
}

/** The outgoing server that goes with an incoming one. */
async function outgoingFor(imapHost: string, domain: string, deps: ServerFinderDeps): Promise<FoundServer | null> {
  const names = publicNames([/^imap/.test(imapHost) ? imapHost.replace(/^imap/, 'smtp') : null, imapHost, `smtp.${domain}`]);
  for (const [address, onIt] of await machinesOf(names, deps)) {
    const found = await serverAt('smtp', address, onIt, deps);
    if (found) return found;
  }
  return null;
}

/** The best-ranked result, without waiting long for a better one that is slow. */
function bestOf<T>(work: readonly Promise<T | null>[], settleMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const results: (T | null | undefined)[] = work.map(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const decide = (late: boolean) => {
      for (const result of results) {
        if (result === undefined && !late) return;
        if (result) {
          clearTimeout(timer);
          resolve(result);
          return;
        }
      }
      if (!late) resolve(null);
    };
    work.forEach((promise, i) => {
      promise.catch(() => null).then((value) => {
        results[i] = value;
        decide(false);
        if (value && !timer) timer = setTimeout(() => decide(true), settleMs);
      });
    });
    decide(false);
  });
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
  if (!isPublicMailDomain(domain) || exchanges.length === 0 || isLookalikeDomain(domain)) return null;

  // A security gateway only passes mail on: its machines hold no mailboxes.
  const gateway = mxHintFromRecords(mx) !== null;
  const mxHosts = gateway ? [] : exchanges.filter((host) => isPublicMailDomain(host) || CLOUDFLARE_ORIGIN.test(host)).slice(0, 2);
  const mail = [...new Set([`mail.${domain}`, `imap.${domain}`, ...mxHosts])];
  const [provider, machines] = await Promise.all([
    knownProvider(domain, deps),
    machinesOf([...new Set([...mail, domain])], deps),
  ]);
  if (provider) {
    return {
      source: 'cname',
      imap: { host: provider.imapHost, port: provider.imapPort, security: provider.imapSecurity },
      smtp: { host: provider.smtpHost, port: provider.smtpPort, security: provider.smtpSecurity },
    };
  }

  const pair = async (address: string, names: readonly string[]): Promise<FoundServers | null> => {
    const imap = await serverAt('imap', address, names, deps);
    const smtp = imap ? await outgoingFor(imap.host, domain, deps) : null;
    return imap && smtp ? { source: 'probe', imap, smtp } : null;
  };

  const own = [...machines].filter(([, names]) => names.some((name) => mail.includes(name)));
  const found = await bestOf(own.map(([address, names]) => pair(address, names)), settleMs);
  if (found || gateway) return found;

  const base = mxHosts[0] ? mxBaseDomain(mxHosts[0]) : null;
  if (!base || base === domain) return null;
  return bestOf(publicNames([`imap.${base}`, `mail.${base}`]).map(async (name) => {
    const address = await deps.address(name);
    return address ? pair(address, [name]) : null;
  }), settleMs);
}
