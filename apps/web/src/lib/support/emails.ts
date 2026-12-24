/**
 * Notify the support inbox via Resend, with the customer as Reply-To.
 * Pelset sends the acknowledgement when it receives the ticket.
 */
import type { Resend } from 'resend';
import { createResend } from '@/lib/email/resend';
import { appEnv } from '@/lib/env/app-env';

import { planDisplayName } from '@/lib/stripe/plans';
import type { TicketContext } from '@/lib/support/context';
import { SUPPORT_CATEGORY_LABELS, type SupportCategory, type SupportTicketSource } from '@/lib/support/validation';

// SUPPORT_INBOX and SUPPORT_FROM env vars exist for staging, so its tickets
// never land in the real support mailbox. Production leaves both unset.
export const SUPPORT_INBOX = process.env.SUPPORT_INBOX || 'support@mcpemails.com';
export const SUPPORT_FROM = process.env.SUPPORT_FROM || `MCPEmails Support <${SUPPORT_INBOX}>`;

export interface ComposedEmail {
  subject: string;
  body: string;
  htmlBody: string;
}

export interface TicketEmailInput {
  ref: string;
  email: string;
  category: SupportCategory;
  subject: string;
  message: string;
  source: SupportTicketSource;
  context: TicketContext;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** One line: CR/LF and other controls become spaces. Header injection guard. */
export function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function mailboxHealthLabel(m: TicketContext['mailboxes'][number]): string {
  if (m.health === 'reconnect_required') return `needs reconnect (status ${m.status})`;
  if (m.health === 'unavailable') return `unavailable (status ${m.status})`;
  return m.status;
}

function contextLines(input: TicketEmailInput): string[] {
  const c = input.context;
  // The app attaches no account details, so "none" would be a wrong answer.
  if (c.app) {
    return [
      `Ref: ${input.ref}`,
      `Email: ${input.email}`,
      `Category: ${SUPPORT_CATEGORY_LABELS[input.category]} (${input.category})`,
      `Source: ${input.source}`,
      `App: ${c.app.version ?? '-'} | ${c.app.platform ?? '-'} ${c.app.os ?? ''}`.trimEnd(),
      'Workspace, plan and mailboxes: not attached by the app',
    ];
  }
  const mailboxes = c.mailboxes.length
    ? c.mailboxes.map((m) =>
        // Address first: five inboxes on one host are otherwise identical.
        // Health is the mcp-server's rule; the raw row status follows when
        // they differ (an 'active' row whose password was refused).
        `  - ${[
          m.email ?? '(no address)',
          m.service ? `${m.provider}/${m.service}` : m.provider,
          m.host,
          mailboxHealthLabel(m),
          m.last_error_code ? `error: ${m.last_error_code}` : null,
        ]
          .filter(Boolean)
          .join(' | ')}`,
      )
    : ['  (none)'];
  return [
    `Ref: ${input.ref}`,
    `Email: ${input.email}`,
    `Category: ${SUPPORT_CATEGORY_LABELS[input.category]} (${input.category})`,
    `Source: ${input.source}`,
    `Workspace: ${c.workspace_id ?? '-'}`,
    // Display name for reading, slug in brackets for support lookups.
    `Plan: ${c.plan ? `${planDisplayName(c.plan)} (${c.plan})` : '-'}`,
    'Mailboxes:',
    ...mailboxes,
    `From: ${c.from ?? '-'}`,
    `Provider: ${c.provider ?? '-'}`,
    `Code: ${c.code ?? '-'}`,
  ];
}

export function buildSupportTicketEmail(input: TicketEmailInput): ComposedEmail {
  const subject = oneLine(`[${input.ref}] ${SUPPORT_CATEGORY_LABELS[input.category]}: ${input.subject}`);
  const ctx = contextLines(input);
  const body = `${input.message}\n\n-- \n${ctx.join('\n')}\n`;
  const htmlBody = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
<div style="white-space:pre-wrap;font-size:15px;line-height:1.6;">${escapeHtml(input.message)}</div>
<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;">
<pre style="font-size:12px;color:#475569;line-height:1.5;white-space:pre-wrap;">${escapeHtml(ctx.join('\n'))}</pre>
</body></html>`;
  return { subject, body, htmlBody };
}

/**
 * Resend Idempotency-Key for a ticket or contract email. Staging and production
 * share one Resend account and both number refs from MCPE-1001, so the key
 * carries the environment: without it production's first tickets reused keys
 * staging had spent that day and Resend refused them (409 within 24 hours).
 */
export function supportIdempotencyKey(prefix: string, kind: string, ref: string): string {
  return `${prefix}-${appEnv()}-${kind}-${ref}`.slice(0, 256);
}

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  return key ? createResend(key) : null;
}

function safeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.:\- ]{1,120}$/i.test(value) ? value : 'unexpected_response';
}

async function send(
  kind: string,
  ref: string,
  message: { to: string; replyTo: string } & ComposedEmail,
): Promise<boolean> {
  try {
    const resend = getResend();
    if (!resend) {
      console.error(`[support-email] no RESEND_API_KEY configured; ${kind} for ${ref} not sent`);
      return false;
    }
    const { error } = await resend.emails.send(
      {
        from: SUPPORT_FROM,
        to: message.to,
        replyTo: message.replyTo,
        subject: message.subject,
        html: message.htmlBody,
        text: message.body,
      },
      { idempotencyKey: supportIdempotencyKey('support', kind, ref) },
    );
    if (error) {
      console.error(`[support-email] ${kind} FAILED for ${ref}: ${safeCode(error.message)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[support-email] ${kind} for ${ref} threw, swallowed:`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

/** To the support inbox, Reply-To the customer. Never throws. */
export function sendSupportTicketEmail(input: TicketEmailInput): Promise<boolean> {
  return send('ticket', input.ref, { to: SUPPORT_INBOX, replyTo: input.email, ...buildSupportTicketEmail(input) });
}
