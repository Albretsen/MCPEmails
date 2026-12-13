/**
 * lib/email/outbound-addresses.ts: the ONE place that says which addresses
 * MCPEmails connects to mail servers from (MCPE-19).
 *
 * The public page /docs/connection-addresses renders from this module, and the
 * connect help and the MCP tool errors link to that page. Change an address
 * here and nowhere else.
 *
 * Facts, checked on 2026-12-08:
 *
 *   - The mail relay: tinyproxy on relay.mcpemails.com, a Hetzner server
 *     outside AWS. It has an IPv4 address only (no AAAA record), so relayed
 *     mail never arrives over IPv6. Production sets SMTP_RELAY_URL to it; the
 *     edge function (supabase/functions/mcp-server/smtp-relay.ts) and the web
 *     app (mail-relay.ts) tunnel through it. TLS stays end to end.
 *   - Direct connections leave from Supabase Edge Functions and Vercel
 *     Functions, both on AWS. Neither has a fixed outbound address: Supabase
 *     documents that Edge Functions do not use a static IP or a small stable
 *     range (supabase.com/docs/guides/troubleshooting/why-supabase-edge-
 *     functions-cannot-provide-static-egress-ips-for-whitelisting-3d78b0), and
 *     Vercel Functions use dynamic addresses unless the paid Static IPs or
 *     Secure Compute features are on (vercel.com/docs/networking/static-ips),
 *     which this project does not use. So no direct address is published: a
 *     host that must allowlist uses the relay route instead.
 */

/** Path of the public docs page rendered from this module. */
export const CONNECTION_ADDRESSES_PATH = '/docs/connection-addresses';

/** The relay's host name. Its reverse DNS points back at it. */
export const RELAY_HOSTNAME = 'relay.mcpemails.com';

/** Every address the relay connects from. IPv4 only. */
export const RELAY_IPV4 = ['91.98.23.184'] as const;

/** The relay has no IPv6 address; listed so the page can say so. */
export const RELAY_IPV6: readonly string[] = [];

/** Ports the relay connects to on a mail server (submission and IMAP over TLS). */
export const RELAY_PORTS = { imap: 993, smtp: 587 } as const;

/** Where direct connections come from: shared cloud ranges that change. */
export const DIRECT_EGRESS = {
  providers: ['Supabase Edge Functions', 'Vercel Functions'],
  network: 'Amazon Web Services (AWS)',
  fixed: false,
} as const;

/** The date these facts were last checked, shown on the page. */
export const ADDRESSES_CHECKED_ON = '2026-12-08';
