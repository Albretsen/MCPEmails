import { publicRequestUrl } from '@/lib/deploy/direct-staging';
import { isStaging } from '@/lib/env/app-env';
import { DASHBOARD_KEY, PREVIEW_KEY } from '@/lib/experiments/air-journey';

export function GET(request: Request) {
  if (!isStaging()) return new Response(null, { status: 404 });
  const url = publicRequestUrl(request.url);
  const next = url.searchParams.get('next') ?? '/';
  if (!next.startsWith('/') || next.startsWith('//') || /[\\\s]/.test(next)) {
    return new Response(null, { status: 400 });
  }
  const target = new URL(next, url);
  if (target.origin !== url.origin || target.pathname.startsWith('//')) {
    return new Response(null, { status: 400 });
  }

  const headers = new Headers({ Location: target.href, 'Cache-Control': 'private, no-store' });
  for (const [param, key] of [['journey', PREVIEW_KEY], ['dashboard', DASHBOARD_KEY]]) {
    const arm = url.searchParams.get(param);
    if (arm === null) continue;
    if (arm !== 'air' && arm !== 'control' && arm !== 'reset') {
      return new Response(null, { status: 400 });
    }
    // Explicit reviewer preference only. Session lifetime, no identifier.
    const value = arm === 'reset' ? '; Max-Age=0' : arm;
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    headers.append('Set-Cookie', `${key}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}`);
  }
  return new Response(null, { status: 303, headers });
}
