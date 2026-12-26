import { ONBOARDING_RETURN_TTL_SECONDS, authorizeReturnPath } from '@/lib/onboarding/outlook-return';
import { DIRECTORY_CLIENT } from '../../../../../supabase/functions/mcp-server/directory-inbox.ts';
import { mailboxCopy } from '@/lib/stripe/mailbox-copy';
import { NextResponse, type NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { mailboxConsent } from '@/lib/stripe/mailbox-consent';
import type { MailboxAddonDeps } from '@/lib/stripe/mailbox-addon';

function cookieName(state: string) {
  return 'mailbox-' + createHash('sha256').update(state).digest('hex').slice(0, 24);
}

export function oauthApproval(request: NextRequest, state: string) {
  return request.cookies.get(cookieName(state))?.value;
}

// Before leaving for the provider, get an explicit POST. Only the browser
// starting this particular OAuth flow can carry approval back to its callback.
export async function beginMailboxOAuth(
  request: Request, db: MailboxAddonDeps['db'], workspaceId: string, userId: string, provider: string,
) {
  // This task cannot accept a charge, even with a quote from another tab.
  const task = new URL(request.url).searchParams.get('view') === 'task';
  const token = !task && request.method === 'POST' ? String((await request.formData()).get('quote') ?? '') : '';
  const language = request.headers.get('Accept-Language');
  const copy = mailboxCopy(language);
  const result = await mailboxConsent({ language, db, workspaceId, userId, target: provider, token });
  const q = result.quote;
  if (q || result.error) {
    if (task) return { response: NextResponse.redirect(
      new URL('/dashboard/inboxes?view=task&error=inbox_limit_reached', process.env.NEXT_PUBLIC_APP_URL!), 303,
    ) };
    const content = q ? `
      <h1>${copy.title}</h1>
      <p>${copy.detail}</p>
      <p>${q.rate}<br>${copy.renews} ${q.renewal}</p>
      <p><strong>${copy.today} · ${q.due}</strong></p>
      <p>${copy.notice}</p>
      <form method="post"><input type="hidden" name="quote" value="${q.token}">
      <button>${copy.continue} · ${q.due}</button></form>` : `<p>${result.error}</p>`;
    return { response: new NextResponse(`<!doctype html><html lang="${copy.locale}"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>${copy.title} · MCP Emails</title>
      <style>body{max-width:30rem;margin:10vh auto;padding:1.5rem;font:17px/1.5 system-ui;color:#163530}
      button{background:#134e43;color:white;font:inherit;border:0;border-radius:8px;padding:12px 18px;cursor:pointer}
      a{color:inherit;display:inline-block;margin-top:16px}</style><main>MCP Emails${content}
      <a href="/dashboard">${copy.cancel}</a></main></html>`, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
    } }) };
  }
  return { redirect(url: string | URL, state: string) {
    const response = NextResponse.redirect(url, 303);
    const back = directoryTarget(new URL(request.url).searchParams.get('return_to'));
    if (back) response.cookies.set('directory-' + cookieName(state), encodeURIComponent(back), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/auth/' + provider + '/callback', maxAge: ONBOARDING_RETURN_TTL_SECONDS,
    });
    if (result.approval) response.cookies.set(cookieName(state), token, {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/auth/' + provider + '/callback', maxAge: 600,
    });
    return response;
  } };
}

function directoryTarget(value: string | null) {
  if (value === '/authorize/directory') return value;
  const path = authorizeReturnPath(value);
  return path && new URL(path, 'https://example.invalid').searchParams.get('client_id') === DIRECTORY_CLIENT ? path : null;
}

// The cookie is scoped to one provider and one OAuth attempt. It controls
// navigation only. The consent page validates the full request again.
export function directoryReturn(request: NextRequest, response: NextResponse) {
  const state = new URL(request.url).searchParams.get('state');
  if (!state || !response.headers.has('location')) return response;
  const name = 'directory-' + cookieName(state);
  const raw = request.cookies?.get(name)?.value;
  if (!raw) return response;
  let path;
  try { path = directoryTarget(decodeURIComponent(raw)); } catch { return response; }
  if (!path) return response;
  const target = new URL(path, process.env.NEXT_PUBLIC_APP_URL!);
  const success = new URL(response.headers.get('location')!, target).searchParams.has('connected');
  target.searchParams.set(success ? 'connected' : 'failed', '1');
  response.headers.set('location', target.href);
  response.headers.set('Cache-Control', 'no-store');
  response.cookies.set(name, '', { path: new URL(request.url).pathname, maxAge: 0 });
  return response;
}
