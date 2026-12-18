import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

// A presentation hint only. Provider callbacks must still validate and consume
// the complete stored state before doing anything with an authorization code.
export function mailboxNonce(request: Request) {
  const nonce = randomBytes(32).toString('base64url');
  return new URL(request.url).searchParams.get('view') === 'task' ? 'task_' + nonce : nonce;
}

const marker = 'mailbox-task-return';
const taskState = /^(?:shared\.)?task_[\w-]{43}(?:\.|$)/;
const back = '/dashboard/inboxes?view=task';

function scope(response: NextResponse) {
  const location = response.headers.get('location');
  if (!location) return response;
  const target = new URL(location);
  if (target.origin !== new URL(process.env.NEXT_PUBLIC_APP_URL!).origin) return response;
  if (target.pathname === '/login') {
    target.search = new URLSearchParams({ redirect: back }).toString();
  } else if (target.pathname === '/dashboard' || target.pathname === '/dashboard/inboxes') {
    target.pathname = '/dashboard/inboxes';
    target.searchParams.delete('onboarding_client');
    target.searchParams.set('view', 'task');
  } else return response;
  response.headers.set('location', target.href);
  return response;
}

export function mailboxStart(request: Request, response: NextResponse) {
  const url = new URL(request.url);
  if (url.searchParams.get('view') !== 'task') return response;
  const state = new URL(response.headers.get('location') || url).searchParams.get('state');
  if (state && taskState.test(state)) {
    // Fall back only for provider cancellations that omit state. A parallel
    // normal web flow with its own state must keep its normal destination.
    response.cookies.set(marker, '1', { httpOnly: true, secure: true, sameSite: 'lax',
      path: url.pathname + '/callback', maxAge: 600 });
  }
  return scope(response);
}

export function isMailboxTaskReturn(request: NextRequest) {
  const state = new URL(request.url).searchParams.get('state');
  return state ? taskState.test(state) : request.cookies.get(marker)?.value === '1';
}

export function mailboxReturn(request: NextRequest, response: NextResponse) {
  if (!isMailboxTaskReturn(request)) return response;
  response.cookies.set(marker, '', { httpOnly: true, secure: true, sameSite: 'lax',
    path: new URL(request.url).pathname, maxAge: 0 });
  return scope(response);
}
