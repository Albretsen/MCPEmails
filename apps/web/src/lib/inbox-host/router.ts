import type { NextRequest } from 'next/server';
import { isInboxHost, origin } from './config';
import * as pages from './pages';
import * as metadata from './metadata';
import * as authorize from './authorize';
import * as signin from './signin';
import * as mailboxes from './mailboxes';
import * as providers from './providers';
import { register } from './register';
import { revoke } from './revoke';
import { token } from './token';

type Handler = (request: NextRequest) => Response | Promise<Response>;

/** Every address that exists on the inbox host. Anything else is its 404. */
export const ROUTES: Readonly<Record<string, Handler>> = {
  'GET /': pages.home,
  'GET /docs': pages.docs,
  'GET /privacy': pages.privacy,
  'GET /terms': pages.terms,
  'GET /support': pages.support,
  'GET /robots.txt': pages.robots,

  'GET /.well-known/oauth-protected-resource': metadata.protectedResource,
  'GET /.well-known/oauth-protected-resource/mcp': metadata.protectedResource,
  'GET /.well-known/oauth-authorization-server': metadata.authorizationServer,
  'GET /.well-known/openid-configuration': metadata.authorizationServer,

  'GET /authorize': authorize.consentPage,
  'POST /authorize': authorize.decide,
  'POST /oauth/register': register,
  'POST /oauth/token': token,
  'POST /oauth/revoke': revoke,

  'GET /signin': signin.signInPage,
  'POST /signin': signin.sendCode,
  'POST /signin/code': signin.verifyCode,
  'GET /signin/google': signin.startGoogle,
  'GET /auth/callback': signin.googleCallback,
  'POST /signout': signin.signOut,

  'GET /connect': mailboxes.connectPage,
  'POST /connect/remove': mailboxes.removeMailbox,
  'POST /connect/disconnect': mailboxes.disconnectApp,
  'GET /auth/outlook': providers.start,
  'GET /auth/fastmail': providers.start,
  'GET /auth/zoho': providers.start,
  'GET /auth/outlook/callback': providers.callback,
  'GET /auth/fastmail/callback': providers.callback,
  'GET /auth/zoho/callback': providers.callback,
};

const CORS_PATHS = /^\/(?:oauth\/|\.well-known\/)/;
/** Called by OAuth clients from their own servers or origins, never by a form. */
const MACHINE_POSTS = new Set(['/oauth/register', '/oauth/token', '/oauth/revoke']);

/** The path on the inbox host, without the internal rewrite prefix. */
export function hostPath(pathname: string): string {
  const path = pathname.replace(/^\/inbox-host(?=\/|$)/, '').replace(/\/+$/, '');
  return path || '/';
}

export async function handle(request: NextRequest): Promise<Response> {
  // Reached on any other host, these pages do not exist.
  if (!isInboxHost(request.headers.get('host'))) return new Response('Not found', { status: 404 });

  const path = hostPath(new URL(request.url).pathname);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  if (method === 'OPTIONS' && CORS_PATHS.test(path)) return metadata.preflight();

  const handler = ROUTES[`${method} ${path}`];
  if (!handler) {
    const allowed = Object.keys(ROUTES).filter((key) => key.endsWith(` ${path}`)).map((key) => key.split(' ')[0]);
    return allowed.length
      ? new Response(null, { status: 405, headers: { Allow: allowed.join(', ') } })
      : pages.notFound();
  }
  // A form on this host is the only thing that may post to these.
  if (method === 'POST' && !MACHINE_POSTS.has(path) && request.headers.get('origin') !== origin()) {
    return pages.failure('This page was opened from somewhere else. Go back and try again.', 403);
  }
  return handler(request);
}
