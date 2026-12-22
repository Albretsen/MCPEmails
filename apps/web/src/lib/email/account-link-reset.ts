/**
 * The one-time notice after account_link_reset() (migration 20261222203000)
 * removed older access from an account: a provider vouched for the address for
 * the first time, so the old password, sessions, API keys and app connections
 * are gone and the owner has to connect their AI apps again.
 *
 * TRANSACTIONAL security mail: sent straight through Resend, with no lifecycle
 * suppression. At most once per reset: the row is claimed before the send, so
 * two sign-ins at the same moment cannot both send it.
 *
 * ENV. RESEND_API_KEY; ACCOUNT_EMAIL_FROM (optional), as account-deleted.ts.
 */
import type { User } from '@supabase/supabase-js';
import { accountDeletedLocale } from '@/lib/email/account-deleted';
import { ACCOUNT_LINK_RESET_COPY, type AccountLinkResetLocale } from '@/lib/email/account-link-reset-copy';
import { createResend } from '@/lib/email/resend';
import { SUPPORT_FROM, SUPPORT_INBOX } from '@/lib/support/emails';
import type { createServiceRoleClient } from '@/lib/supabase/service';

const PROVIDER_LABEL: Record<string, string> = {
  google: 'Google',
  github: 'GitHub',
  apple: 'Apple',
  azure: 'Microsoft',
};

/** Only an account with more than one way in, a provider among them, can have a reset. */
export function mayHaveLinkReset(user: Pick<User, 'app_metadata'> | null | undefined): boolean {
  const providers: unknown = user?.app_metadata?.providers;
  return Array.isArray(providers) && providers.length > 1;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function buildAccountLinkResetEmail(params: {
  email: string;
  provider: string;
  locale: AccountLinkResetLocale;
  support?: string;
}): { subject: string; text: string; html: string } {
  const c = ACCOUNT_LINK_RESET_COPY[params.locale];
  const paragraphs = [
    c.greeting,
    c.what(PROVIDER_LABEL[params.provider] ?? params.provider, params.email),
    c.removed,
    c.next,
    c.notYou(params.support ?? SUPPORT_INBOX),
    c.signoff,
  ];
  const html = `<!DOCTYPE html>
<html lang="${params.locale}">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:32px 16px;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
${paragraphs.map((p) => `    <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(p)}</p>`).join('\n')}
  </div>
</body>
</html>`;
  return { subject: c.subject, text: paragraphs.join('\n\n'), html };
}

/** Claims and sends any notice this user is owed. Never throws. */
export async function sendAccountLinkResetNotice(
  service: ReturnType<typeof createServiceRoleClient>,
  userId: string,
): Promise<void> {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.error('[account-link-reset-email] RESEND_API_KEY is not set; notice not sent');
      return;
    }
    const { data: claimed, error: claimError } = await service
      .from('account_link_resets')
      .update({ notified_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('notified_at', null)
      .select('email, provider');
    if (claimError) {
      console.error('[account-link-reset-email] claim failed:', claimError.message);
      return;
    }
    const reset = claimed?.[0];
    if (!reset) return;

    const { data: workspace } = await service
      .from('workspaces')
      .select('acquisition_locale')
      .eq('owner_id', userId)
      .not('acquisition_locale', 'is', null)
      .limit(1)
      .maybeSingle();
    const mail = buildAccountLinkResetEmail({
      email: reset.email,
      provider: reset.provider,
      locale: accountDeletedLocale(workspace?.acquisition_locale) ?? 'en',
    });
    const { error } = await createResend(key).emails.send({
      from: process.env.ACCOUNT_EMAIL_FROM || SUPPORT_FROM,
      to: reset.email,
      replyTo: SUPPORT_INBOX,
      ...mail,
    });
    if (error) console.error('[account-link-reset-email] Resend refused the notice:', error.message);
  } catch (err) {
    console.error('[account-link-reset-email] send failed:', err instanceof Error ? err.message : String(err));
  }
}
