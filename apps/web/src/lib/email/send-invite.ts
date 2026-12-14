import type { Resend } from 'resend';
import { isStaging } from '@/lib/env/app-env';
import { createResend } from '@/lib/email/resend';
import { emailLocale, type EmailLocale } from '@/lib/email/email-locale';
import { boldValues, transactionalCopy } from '@/lib/email/transactional-copy';
import {
  outcomeFromSendAnswer,
  outcomeFromThrow,
  type InviteDeliveryOutcome,
} from '@/lib/workspace/invite-delivery';

/**
 * Thin wrapper around Resend for sending workspace invite emails.
 *
 * LANGUAGE. The person being invited has no account yet, so there is no
 * signup language of their own to read. The email goes out in the language of
 * the workspace they are invited to (its `acquisition_locale`, passed in by
 * the two invite routes), English when that is unknown. The copy is in
 * transactional-copy.ts and follows the invite page the link opens.
 *
 * Requires:
 *   RESEND_API_KEY       : API key from resend.com
 *   RESEND_FROM_EMAIL    : Verified sender address (default: invites@mcpemails.com)
 *   NEXT_PUBLIC_APP_URL  : Base URL for building accept links (default: https://mcpemails.com)
 */

function getResend(): Resend {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  return createResend(key, undefined, undefined, 'account');
}

const FROM =
  process.env.RESEND_FROM_EMAIL ?? 'MCPEmails <invites@mcpemails.com>';

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? 'https://mcpemails.com';

export interface SendInviteEmailParams {
  to: string;
  inviterName: string;
  workspaceName: string;
  role: string;
  /** Raw 64-char hex token, appended to the accept URL. */
  rawToken: string;
  /** The inviting workspace's language (any stored locale value). Absent or unknown sends English. */
  locale?: EmailLocale | string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface InviteEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * The accept link for a raw token. The invite routes also hand it to the admin
 * (never to anyone else), so an invite whose email did not go out can be
 * shared by hand.
 */
export function inviteAcceptUrl(rawToken: string): string {
  return `${APP_URL}/invite/${rawToken}`;
}

/** Pure: the invite email in the workspace's language. */
export function buildInviteEmail(params: Omit<SendInviteEmailParams, 'to'>): InviteEmail {
  const { inviterName, workspaceName, role, rawToken } = params;
  const c = transactionalCopy(emailLocale(params.locale));
  const t = c.invite;
  const acceptUrl = inviteAcceptUrl(rawToken);

  const roleLabel = role === 'admin' ? t.roles.admin : role === 'viewer' ? t.roles.viewer : t.roles.member;
  const subject = t.subject(workspaceName);
  // The names come from user input (a display name, a workspace name): they
  // are escaped here, and set in bold without any markup in the copy itself.
  const sentence = boldValues([inviterName, workspaceName, roleLabel], t.body, {
    escape: escapeHtml,
    strongStyle: 'color:#0f172a;',
  });

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(c.lang)}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(t.titleTag(workspaceName))}</title>
</head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">

          <!-- Header -->
          <tr>
            <td style="background:#0f172a;padding:28px 40px;">
              <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">MCPEmails</span>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 40px 32px;">
              <p style="margin:0 0 6px;font-size:22px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">
                ${escapeHtml(t.heading)}
              </p>
              <p style="margin:0 0 24px;font-size:15px;color:#64748b;line-height:1.5;">
                ${sentence}
              </p>

              <!-- CTA button -->
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background:#0f172a;border-radius:8px;">
                    <a href="${acceptUrl}"
                       style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;letter-spacing:-0.1px;">
                      ${escapeHtml(t.cta)}
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;line-height:1.5;">
                ${escapeHtml(t.copyLink)}<br/>
                <a href="${acceptUrl}" style="color:#3b82f6;word-break:break-all;">${acceptUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.6;">
                ${escapeHtml(t.expires)} ${escapeHtml(t.ignore)}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    subject,
    '',
    t.textBody(inviterName, roleLabel),
    '',
    t.acceptHere,
    acceptUrl,
    '',
    t.expires,
  ].join('\n');

  return { subject, text, html };
}

/**
 * Sends the invite and says what happened. Never throws: a refused, skipped
 * (non-production allowlist) or thrown send comes back as an outcome the
 * routes store on the invite row and show the admin.
 */
export async function sendInviteEmail(params: SendInviteEmailParams): Promise<InviteDeliveryOutcome> {
  const { subject, text, html } = buildInviteEmail(
    isStaging() ? { ...params, inviterName: 'An administrator', workspaceName: 'MCPEmails staging' } : params,
  );

  try {
    const resend = getResend();
    const answer = await resend.emails.send({
      from: FROM,
      to: params.to,
      // A reply is usually someone stuck, so it goes to the support mailbox.
      replyTo: 'support@mcpemails.com',
      subject,
      html,
      text,
    });
    const outcome = outcomeFromSendAnswer(answer);
    if (outcome.status !== 'sent') {
      console.warn(`[send-invite] invite email ${outcome.status}: ${outcome.error}`);
    }
    return outcome;
  } catch (err) {
    console.error('[send-invite] invite email threw:', err instanceof Error ? err.message : String(err));
    return outcomeFromThrow(err);
  }
}
