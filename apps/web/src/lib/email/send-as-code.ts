import { isStaging } from '@/lib/env/app-env';
import { createResend } from '@/lib/email/resend';
import { emailLocale, type EmailLocale } from '@/lib/email/email-locale';
import { boldValues, transactionalCopy } from '@/lib/email/transactional-copy';

/**
 * The Send As verification mail: a 6-digit code sent TO the address being
 * added, which proves mail for it reaches the person adding it. See
 * lib/inboxes/send-as.ts.
 *
 * Carries nothing the requester typed except the two addresses, both of which
 * have passed the From-header address check, so it cannot be turned into a
 * way to mail arbitrary text to a third party.
 *
 * LANGUAGE. The person reading the code is the person adding the address, so
 * it goes out in their workspace's `acquisition_locale`, passed in by the
 * route (src/lib/email/email-locale.ts); English when unknown. The copy is in
 * transactional-copy.ts.
 *
 * Requires RESEND_API_KEY; sends from RESEND_FROM_EMAIL like the invite mail.
 * That address must be on a domain verified in our Resend account
 * (mcpemails.com). Otherwise Resend refuses every code with "domain is not
 * verified", which happened from 2026-10-25 until the variable was moved off
 * an old domain on 2026-10-29. A change to the variable needs a deploy.
 */

const FROM = process.env.RESEND_FROM_EMAIL ?? 'MCPEmails <invites@mcpemails.com>';

export interface SendAsCodeEmail {
  subject: string;
  text: string;
  html: string;
}

export interface SendAsCodeParams {
  to: string;
  inboxAddress: string;
  code: string;
  /** The workspace's language (any stored locale value). Absent or unknown sends English. */
  locale?: EmailLocale | string | null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function buildSendAsCodeEmail(params: SendAsCodeParams): SendAsCodeEmail {
  const { to, inboxAddress, code } = params;
  const c = transactionalCopy(emailLocale(params.locale));
  const t = c.sendAs;
  const subject = t.subject(code);
  const text = [
    t.asked(to, inboxAddress),
    '',
    `${t.yourCode}${c.colon}${code}`,
    '',
    t.enter,
    '',
    t.notYou,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(c.lang)}">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:32px 16px;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
      ${boldValues([to, inboxAddress], t.asked, { escape: escapeHtml })}
    </p>
    <p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,Menlo,monospace;">${escapeHtml(code)}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(t.enter)}</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">${escapeHtml(t.notYou)}</p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

export async function sendSendAsCode(params: SendAsCodeParams): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const email = buildSendAsCodeEmail(
    isStaging() ? { ...params, inboxAddress: 'your staging mailbox' } : params,
  );
  const { error } = await createResend(key, undefined, undefined, 'account').emails.send({
    from: FROM,
    to: params.to,
    // A reply is usually someone stuck, so it goes to the support mailbox.
    replyTo: 'support@mcpemails.com',
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
  if (error) throw new Error(`Resend error: ${error.message}`);
}
