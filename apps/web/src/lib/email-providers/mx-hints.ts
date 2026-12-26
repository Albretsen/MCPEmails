/**
 * What a domain's MX says when it does NOT say where to read the mail.
 *
 * Browser-safe, no imports: the autodiscover route returns one of these next
 * to `found: false`, and the connect modal turns it into one notice.
 *
 * The cases, the first three taken from the autofill misses in production
 * (inbox_autofill_lookups, 2026-10-30 to 2026-12-02):
 *
 *  - microsoft365: the MX is Microsoft's (isMicrosoft365MxHost). Exchange
 *    Online refuses password sign-in over IMAP, so no host we could fill in
 *    would work; the mailbox connects through Microsoft sign-in. 21 workspaces
 *    tried such a mailbox over IMAP in 90 days and none connected.
 *  - gateway: the MX is a security gateway (Proofpoint, Cisco, Mimecast, ...)
 *    that filters mail before handing it to the real server, which the MX
 *    hides. Domains behind Proofpoint or IronPort connected 0% of the time.
 *    Only the company's IT knows the IMAP host.
 *  - own_host: the MX names a host whose customers each read mail from their
 *    own server (SiteGround, Krystal). We cannot prefill the name, but we can
 *    say where the host shows it. SiteGround alone was 30 autofill misses.
 *  - microsoft365_china: the MX is that of Microsoft 365 operated by 21Vianet,
 *    the separate Chinese edition. Its accounts do not exist at the sign-in we
 *    use, so there is nothing to offer yet and the form has to say so.
 *
 * Patterns are MX names checked against live DNS of each vendor's own and
 * customers' domains on 2026-12-02 (Cisco's against docs.ces.cisco.com
 * "hostnames"). Matched on a label boundary, like the host table.
 */

export type MxHint =
  | { kind: 'microsoft365' }
  | { kind: 'microsoft365_china'; id: string; label: string }
  | { kind: 'gateway'; id: string; label: string }
  | { kind: 'own_host'; id: string; label: string };

interface HintEntry {
  id: string;
  label: string;
  suffixes: readonly string[];
}

/** Security gateways whose MX hides the mailbox's real server. */
export const MAIL_GATEWAYS: readonly HintEntry[] = [
  { id: 'proofpoint', label: 'Proofpoint', suffixes: ['.pphosted.com'] },
  { id: 'cisco', label: 'Cisco Secure Email', suffixes: ['.iphmx.com'] },
  { id: 'mimecast', label: 'Mimecast', suffixes: ['.mimecast.com'] },
  { id: 'barracuda', label: 'Barracuda', suffixes: ['.barracudanetworks.com'] },
  { id: 'trend_micro', label: 'Trend Micro', suffixes: ['.tmes.trendmicro.com', '.tmes.trendmicro.eu'] },
  { id: 'sophos', label: 'Sophos', suffixes: ['.hydra.sophos.com'] },
  { id: 'hornetsecurity', label: 'Hornetsecurity', suffixes: ['.antispameurope.com'] },
  { id: 'symantec', label: 'Symantec', suffixes: ['.messagelabs.com'] },
  { id: 'forcepoint', label: 'Forcepoint', suffixes: ['.mailcontrol.com'] },
];

/**
 * Hosts whose customers read mail from a per-account server, with the copy
 * key that says where the host shows its name. Sources:
 *   SiteGround: siteground.com/kb/how_to_configure_my_mail_client (Site Tools,
 *     Email, Accounts, Mail Configuration, Manual Settings; 993 and 465).
 *     Its own MX is mx10/20/30.antispam.mailspamprotection.com.
 *   Krystal: help.krystal.io/email/configure-your-email-client (mail.<domain>
 *     or the cPanel server name; 993 and 465). The jellyfish.systems MX is
 *     what Krystal-hosted domains publish in production; Krystal's page does
 *     not name it.
 */
export const OWN_HOST_PROVIDERS: readonly (HintEntry & { whereKey: string })[] = [
  { id: 'siteground', label: 'SiteGround', suffixes: ['.mailspamprotection.com'], whereKey: 'connect.mxHint.whereSiteground' },
  { id: 'krystal', label: 'Krystal', suffixes: ['.jellyfish.systems'], whereKey: 'connect.mxHint.whereKrystal' },
];

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/\.$/, '');
}

function matches(host: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => host.endsWith(suffix) || host === suffix.slice(1));
}

/**
 * MX names only Microsoft 365 (Exchange Online) publishes:
 * `<tenant>.mail.protection.outlook.com`, and `<domain>.<id>.mx.microsoft`,
 * which domains added since July 2026 get (message center MC1048624).
 */
const MICROSOFT_365_MX = ['.mail.protection.outlook.com', '.mx.microsoft'];

/**
 * Microsoft 365 operated by 21Vianet, in China. Not the entry above: "All the
 * national clouds authenticate users separately", at
 * login.partner.microsoftonline.cn, and an app is registered there on its own
 * (learn.microsoft.com/entra/identity-platform/authentication-national-cloud).
 * The MX name is from the 21Vianet endpoint list, row 27
 * (learn.microsoft.com/microsoft-365/enterprise/urls-and-ip-address-ranges-21vianet).
 */
const MICROSOFT_365_CHINA_MX = ['.mail.protection.partner.outlook.cn'];
const MICROSOFT_365_CHINA: MxHint = { kind: 'microsoft365_china', id: '21vianet', label: 'Microsoft 365 (21Vianet)' };

/** True for a Microsoft 365 (Exchange Online) MX host that our Microsoft sign-in reaches. */
export function isMicrosoft365MxHost(exchange: unknown): boolean {
  const host = normalize(exchange);
  return MICROSOFT_365_MX.some((suffix) => host.endsWith(suffix));
}

/** The hint one MX name carries, or null. */
export function mxHintForHost(exchange: unknown): MxHint | null {
  const host = normalize(exchange);
  if (!host) return null;
  if (isMicrosoft365MxHost(host)) return { kind: 'microsoft365' };
  if (matches(host, MICROSOFT_365_CHINA_MX)) return MICROSOFT_365_CHINA;
  const gateway = MAIL_GATEWAYS.find((entry) => matches(host, entry.suffixes));
  if (gateway) return { kind: 'gateway', id: gateway.id, label: gateway.label };
  const own = OWN_HOST_PROVIDERS.find((entry) => matches(host, entry.suffixes));
  if (own) return { kind: 'own_host', id: own.id, label: own.label };
  return null;
}

/**
 * The hint for a domain's MX set: the primary (lowest priority number)
 * exchange decides, because that is the server mail is delivered to first.
 *
 * One exception. A large Chinese company often puts its own relay first and
 * leaves the 21Vianet name behind it. 21Vianet accepts mail only for its own
 * customers, so its name anywhere in the set says where the mailboxes are, and
 * a primary nobody knows would otherwise end in an empty form.
 */
export function mxHintFromRecords(records: readonly { exchange?: unknown; priority?: unknown }[] | null | undefined): MxHint | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const primary = [...records]
    .filter((record) => normalize(record?.exchange).length > 0)
    .sort((a, b) => Number(a?.priority ?? 0) - Number(b?.priority ?? 0))[0];
  if (!primary) return null;
  const hint = mxHintForHost(primary.exchange);
  if (!hint && records.some((record) => matches(normalize(record?.exchange), MICROSOFT_365_CHINA_MX))) return MICROSOFT_365_CHINA;
  return hint;
}

/** The copy key that says where an own_host provider shows the server name. */
export function ownHostWhereKey(id: string | null | undefined): string | null {
  return OWN_HOST_PROVIDERS.find((entry) => entry.id === id)?.whereKey ?? null;
}

/** Narrow an untrusted JSON value (the route's answer) to a hint the modal can render. */
export function parseMxHint(value: unknown): MxHint | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (raw.kind === 'microsoft365') return { kind: 'microsoft365' };
  if (raw.kind === 'microsoft365_china') return MICROSOFT_365_CHINA;
  if (raw.kind === 'gateway') {
    const entry = MAIL_GATEWAYS.find((item) => item.id === raw.id);
    return entry ? { kind: 'gateway', id: entry.id, label: entry.label } : null;
  }
  if (raw.kind === 'own_host') {
    const entry = OWN_HOST_PROVIDERS.find((item) => item.id === raw.id);
    return entry ? { kind: 'own_host', id: entry.id, label: entry.label } : null;
  }
  return null;
}
