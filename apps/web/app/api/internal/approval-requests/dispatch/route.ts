/**
 * POST /api/internal/approval-requests/dispatch
 *
 * Sends "a send waits for your approval" emails and Slack messages for newly
 * held sends (MCPE-12). Called every minute by pg_cron through
 * public.dispatch_approval_request_notices(), only when a send is due. Every
 * rule is in src/lib/approvals/request-notices.ts.
 *
 * AUTH. `X-Dispatch-Secret`, constant-time compared against DISPATCH_SECRET. No
 * body is read: the route claims its own work, so a caller holding the secret
 * cannot choose who gets mail.
 *
 * OUTPUT. Counts only, never an address or a link.
 */
import { timingSafeEqual } from 'node:crypto';

import { NOTICE_LOOP_GUARD_HEADER } from '@/lib/approvals/notice-shared';
import { dispatchApprovalRequests, type RequestSender } from '@/lib/approvals/request-notices';
import { SupabaseRequestStore } from '@/lib/approvals/request-notices-store';
import { postToSlack } from '@/lib/approvals/slack';
import { createResend } from '@/lib/email/resend';
import { createServiceRoleClient } from '@/lib/supabase/service';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const SUPPORT_ADDRESS = 'support@mcpemails.com';
const DEFAULT_FROM = 'MCPEmails <hello@mcpemails.com>';

function authorised(request: Request): boolean {
  const expected = process.env.DISPATCH_SECRET;
  if (!expected) {
    console.error('[approval-requests] DISPATCH_SECRET is not set; refusing every request.');
    return false;
  }
  const provided = request.headers.get('x-dispatch-secret') ?? '';
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Keep anything unexpected out of the logs verbatim. */
function safeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.:\- ]{1,120}$/i.test(value) ? value : 'unexpected_response';
}

const resendSender: RequestSender = async (email) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, reason: 'no_api_key' };
  try {
    const { data, error } = await createResend(key, undefined, undefined, 'approval').emails.send(
      {
        from: process.env.BILLING_EMAIL_FROM ?? DEFAULT_FROM,
        replyTo: SUPPORT_ADDRESS,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: {
          // A forward rule in the approver's own mailbox must never relay this
          // email, which carries a held message and live links.
          [NOTICE_LOOP_GUARD_HEADER]: 'notice',
          ...(email.unsubscribe ? {
            'List-Unsubscribe': `<${email.unsubscribe}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          } : {}),
        },
      },
      { idempotencyKey: email.idempotencyKey },
    );
    if (error) return { ok: false, reason: safeCode(error.message) };
    return { ok: true, id: data?.id ?? null };
  } catch (err) {
    return { ok: false, reason: safeCode(err instanceof Error ? err.message : 'unexpected_error') };
  }
};

export async function POST(request: Request): Promise<Response> {
  if (!authorised(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  const summary = await dispatchApprovalRequests(
    new SupabaseRequestStore(createServiceRoleClient()),
    resendSender,
    postToSlack,
  );
  return Response.json({ ok: true, ...summary });
}
