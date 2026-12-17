import { managedStagingReady } from '@/lib/env/app-env';
import { mobileContext, MobileError } from '@/lib/mobile/auth';
import { createBearerClient } from '@/lib/supabase/bearer';
import { VerifiedInboxRequest } from '@/lib/inboxes/session';
import { canManageInboxes } from '@/lib/workspace/roles';
import { isCompleteAddress } from '@/lib/onboarding/inbox-detect';
import { checkRateLimit } from '@/lib/rate-limit';
import { readBody } from '../settings/handler';
import { GET as detect } from '../../onboarding/detect/route';
import { POST as branded } from '../../inboxes/app-password/route';
import { POST as fastmail } from '../../inboxes/fastmail-app-password/route';
import { POST as imap } from '../../inboxes/imap/route';

export const maxDuration = 90;
export const runtime = 'nodejs';

const origin = 'https://staging.mcpemails.com';
const headers = { 'x-mcpemails-mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const routes = {
  '/api/inboxes/app-password': branded,
  '/api/inboxes/fastmail-app-password': fastmail,
  '/api/inboxes/imap': imap,
} as const;
const fields = new Set(['email', 'username', 'appPassword', 'mode', 'imapHost', 'imapPort', 'imapSecurity',
  'smtpHost', 'smtpPort', 'smtpSecurity', 'service', 'yandexAccountType']);
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Reuse the web connection handlers, including their RLS role checks, host
// guards, account limits, consent requirements and encrypted persistence.
// No cookie fallback, user-supplied headers, echoed credentials or raw errors.
export async function POST(request: Request) {
  try {
    if (!managedStagingReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    if (ctx.fixture || !canManageInboxes(ctx.role)) throw new MobileError(403);
    const input = await readBody(request, 8192);
    if (!object(input) || input.workspaceId !== ctx.workspaceId) throw new MobileError(409);
    if (request.signal.aborted) throw new MobileError(408);
    const user = { id: ctx.userId };
    const account = { user, workspaceId: ctx.workspaceId, supabase: createBearerClient(request.headers.get('authorization')!.slice(7)) };
    const result = (data: object) => Response.json({ user, workspaceId: ctx.workspaceId, ...data }, { headers });
    if (input.action === 'detect') {
      if (Object.keys(input).length !== 3 || typeof input.domain !== 'string' ||
          !/^[a-z0-9.-]{1,253}$/i.test(input.domain)) throw new MobileError(400);
      const response = await detect(new VerifiedInboxRequest(origin + '/api/onboarding/detect?domain=' + input.domain, account));
      if (!response.ok) throw new MobileError(response.status);
      return result({ detection: (await response.json()).detection });
    }
    const { endpoint, body } = input;
    if (input.action !== 'connect' || Object.keys(input).length !== 4 || typeof endpoint !== 'string' ||
        !Object.hasOwn(routes, endpoint) || !object(body) ||
        Object.entries(body).some(([key, value]) => !fields.has(key) ||
          !(typeof value === 'string' || typeof value === 'number')) ||
        typeof body.email !== 'string' || !isCompleteAddress(body.email) || body.email.split('@').length !== 2 ||
        typeof body.appPassword !== 'string' || !body.appPassword.trim() ||
        (endpoint === '/api/inboxes/imap' && !['imap', 'both'].includes(String(body.mode))))
      throw new MobileError(400);
    if (await checkRateLimit('mobile-inbox:' + ctx.userId, 10, 600000)) return result({ issue: 'rate' });
    const response = await routes[endpoint as keyof typeof routes](new VerifiedInboxRequest(origin + endpoint, account, body));
    const answer = await response.json();
    if (response.ok && answer?.success === true) return result({ connected: true });
    const issue = response.status === 402 || answer?.error_code === 'mailbox_confirmation_required' ? 'limit'
      : response.status === 403 ? 'permission' : response.status === 409 ? 'conflict'
      : response.status === 429 ? 'rate' : answer?.error_code === 'auth_failed' ? 'password'
      : response.status === 422 ? 'settings' : 'unavailable';
    return result({ issue });
  } catch (error) {
    return Response.json({}, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}
