import { createResend } from '@/lib/email/resend';
import { emailLocale, type EmailLocale } from '@/lib/email/email-locale';
import { boldValues, transactionalCopy } from '@/lib/email/transactional-copy';

/**
 * "We turned off your webhook": sent once to the workspace owner when the
 * delivery dispatcher (supabase/functions/client-api/webhooks/deliver.ts)
 * disables an endpoint after 24 hours of failed deliveries or 50 failures in
 * a row. Sent through Resend the same way the purchase confirmation is.
 *
 * The email names the endpoint's HOST only. A webhook path often carries a
 * token of the receiver's own, and an email is the wrong place to repeat it.
 *
 * LANGUAGE. The workspace's `acquisition_locale`, read by the route that
 * calls this (src/lib/email/email-locale.ts); English when unknown. The copy
 * is in transactional-copy.ts.
 *
 *   RESEND_API_KEY            Missing = no send, logged, not thrown.
 *   WEBHOOK_EMAIL_FROM        Optional sender override.
 */

// Replies and "write to" links go to the support mailbox; the sender stays hello@.
const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_FROM = `MCPEmails <hello@mcpemails.com>`;
const DEFAULT_APP_URL = 'https://mcpemails.com';

/** What webhookHost answers for a URL it cannot parse. */
const UNKNOWN_HOST = 'your endpoint';

export interface WebhookDisabledEmailInput {
  endpointId: string;
  /** When the endpoint was disabled; part of the idempotency key, so a later disable mails again. */
  disabledAt: string;
  url: string;
  workspaceName: string;
  /** The workspace's language (any stored locale value). Absent or unknown sends English. */
  locale?: EmailLocale | string | null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function webhookHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return UNKNOWN_HOST;
  }
}

export function buildWebhookDisabledEmail(input: WebhookDisabledEmailInput): { subject: string; text: string; html: string } {
  const c = transactionalCopy(emailLocale(input.locale));
  const t = c.webhook;
  const parsed = webhookHost(input.url);
  const host = parsed === UNKNOWN_HOST ? t.yourEndpoint : parsed;
  const link = `${(process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_URL).replace(/\/$/, '')}/dashboard/keys`;
  const lines = [
    t.failed(host, input.workspaceName),
    '',
    `${t.check}${c.colon.trimEnd()}`,
    link,
  ];
  const html = `<p>${boldValues([host, input.workspaceName], t.failed, { escape: escapeHtml })}</p>
<p>${escapeHtml(`${t.check}${c.stop}`)}</p>
<p><a href="${escapeHtml(link)}">${escapeHtml(t.link)}</a></p>`;
  return { subject: t.subject, text: lines.join('\n'), html };
}

export async function sendWebhookDisabledEmail(to: string, input: WebhookDisabledEmailInput): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error('[webhook-disabled-email] RESEND_API_KEY is not set; skipping');
    return false;
  }
  const { subject, text, html } = buildWebhookDisabledEmail(input);
  const { error } = await createResend(key).emails.send(
    { from: process.env.WEBHOOK_EMAIL_FROM ?? DEFAULT_FROM, to, replyTo: SUPPORT_ADDRESS, subject, text, html },
    { idempotencyKey: `webhook-disabled-${input.endpointId}-${input.disabledAt}`.slice(0, 256) },
  );
  if (error) {
    console.error(`[webhook-disabled-email] send failed for endpoint ${input.endpointId}`);
    return false;
  }
  return true;
}
