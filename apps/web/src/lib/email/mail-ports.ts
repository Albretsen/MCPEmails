/**
 * Shared browser and Node mail port policy. Mirror changes in the Deno
 * mcp-server host guard. 2525 is explicit SMTP submission (Brinkster),
 * never a speculative retry for unrelated providers.
 */
export type MailProtocol = 'imap' | 'smtp';

export const ALLOWED_MAIL_PORTS: Readonly<Record<MailProtocol, ReadonlySet<number>>> = {
  imap: new Set([143, 993]),
  smtp: new Set([25, 465, 587, 2525]),
};

export function isAllowedMailPort(protocol: MailProtocol, port: unknown): boolean {
  return typeof port === 'number' && Number.isInteger(port) && ALLOWED_MAIL_PORTS[protocol].has(port);
}

/**
 * The allowed ports for one protocol, ascending, as an array.
 *
 * The set above is the authority; this is the shape a `<select>` needs. Sorted
 * so the options do not depend on the order the set happens to iterate in.
 */
export function allowedMailPorts(protocol: MailProtocol): number[] {
  return Array.from(ALLOWED_MAIL_PORTS[protocol]).sort((a, b) => a - b);
}
