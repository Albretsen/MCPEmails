/**
 * "Send invoices to": the extra addresses that get a copy of every paid
 * invoice (a bookkeeping inbox, an accountant). Stored per user in
 * public.billing_invoice_recipients (20261130180000_invoice_recipients.sql),
 * read by the Stripe webhook on `invoice.paid` (src/lib/email/invoice-copy.ts).
 *
 * The rules here are the same as the database CHECKs, so the route can answer
 * with a readable error before Postgres answers with a constraint name:
 *   - at most MAX_INVOICE_RECIPIENTS addresses,
 *   - each one trimmed and lower-cased, at most 254 characters,
 *   - one @, a dot in the domain, a top-level part of 2+ letters,
 *   - no spaces, angle brackets, commas, semicolons or quotes,
 *   - repeats are dropped silently (typing the same address twice is not an
 *     error worth a message).
 */

export const MAX_INVOICE_RECIPIENTS = 3;

/** Mirrors the regex in public.is_invoice_recipient_list(). */
const ADDRESS = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;".]{2,}$/;

export type InvoiceRecipientsResult =
  | { ok: true; emails: string[] }
  | { ok: false; error: 'too_many' }
  | { ok: false; error: 'invalid'; address: string }
  | { ok: false; error: 'bad_input' };

/** True when one trimmed, lower-cased address passes the rule. */
export function isInvoiceRecipient(address: string): boolean {
  return address.length <= 254 && address === address.toLowerCase() && ADDRESS.test(address);
}

/**
 * Parse what the settings form sends: an array of strings, or one string with
 * the addresses separated by commas, semicolons, spaces or new lines. An empty
 * list is valid and means "stop sending copies".
 */
export function parseInvoiceRecipients(input: unknown): InvoiceRecipientsResult {
  let parts: string[];
  if (typeof input === 'string') {
    parts = input.split(/[\s,;]+/);
  } else if (Array.isArray(input) && input.every((v) => typeof v === 'string')) {
    parts = (input as string[]).flatMap((v) => v.split(/[\s,;]+/));
  } else {
    return { ok: false, error: 'bad_input' };
  }

  const emails: string[] = [];
  for (const raw of parts) {
    const address = raw.trim().toLowerCase();
    if (!address) continue;
    if (!isInvoiceRecipient(address)) return { ok: false, error: 'invalid', address: raw.trim().slice(0, 254) };
    if (!emails.includes(address)) emails.push(address);
  }
  if (emails.length > MAX_INVOICE_RECIPIENTS) return { ok: false, error: 'too_many' };
  return { ok: true, emails };
}
