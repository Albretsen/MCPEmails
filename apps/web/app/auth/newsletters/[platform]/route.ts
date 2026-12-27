/** The way back from a newsletter platform's sign-in page. */
import { NextResponse, type NextRequest } from 'next/server';
import { decryptToken } from '@/lib/crypto';
import { invalidateWorkspaceListings, readSignIn, redirectUri, SIGNIN_COOKIE, signInCookieOptions } from '@/lib/newsletters/connect';
import { newsletterContext } from '@/lib/newsletters/context';
import { exchangeCode } from '../../../../../../supabase/functions/mcp-server/newsletters/platforms/oauth.ts';
import { connectAccount } from '../../../../../../supabase/functions/mcp-server/newsletters/core.ts';
import { isPlatformId, type PlatformId } from '../../../../../../supabase/functions/mcp-server/newsletters/contract.ts';

export async function GET(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  const back = (status: string) => {
    const response = NextResponse.redirect(new URL(`/dashboard/newsletters?status=${status}`, appUrl || request.url));
    // Good for one return only.
    response.cookies.set(SIGNIN_COOKIE, '', { ...signInCookieOptions, maxAge: 0 });
    return response;
  };

  const query = new URL(request.url).searchParams;
  const pending = readSignIn(request.cookies.get(SIGNIN_COOKIE)?.value, {
    platform, state: query.get('state'), decrypt: decryptToken,
  });
  if (!pending || !isPlatformId(platform)) return back('expired');
  const code = query.get('code');
  if (query.has('error') || !code) return back(query.get('error') === 'access_denied' ? 'cancelled' : 'failed');

  try {
    // The person, their role, the plan and the switches are read again now, and
    // the workspace they are looking at must still be the one they started in.
    const context = await newsletterContext();
    if (!context || context.person.userId !== pending.user || context.person.workspaceId !== pending.workspace) return back('expired');
    if (!context.canManage) return back('notAllowed');
    if (context.planAllows !== true) return back(context.planAllows === false ? 'plan' : 'planUnknown');
    if (!context.policy.platforms.includes(platform as PlatformId)) return back('gone');

    const env = context.deps.env;
    const secret = await exchangeCode(platform, {
      clientId: env(`NEWSLETTER_${platform.toUpperCase()}_CLIENT_ID`) ?? '',
      clientSecret: env(`NEWSLETTER_${platform.toUpperCase()}_CLIENT_SECRET`) ?? '',
      redirectUri: redirectUri(context.deps.appUrl, platform),
      code,
      codeVerifier: pending.verifier,
      fetch: context.deps.fetch,
      now: context.deps.now,
    });
    const answer = await connectAccount(context.deps, context.policy, context.person, {
      platform,
      secret,
      canSchedule: context.policy.scheduling && pending.canSchedule,
      browserZone: pending.browserZone,
      renew: pending.renew,
    });
    if (!answer.ok) return back(answer.code === 'other_account' ? 'otherAccount' : 'failed');
    await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return back(answer.reconnected ? 'reconnected' : 'connected');
  } catch (error) {
    console.error('[newsletters] sign-in return failed:', error instanceof Error ? error.name : 'unknown');
    return back('failed');
  }
}
