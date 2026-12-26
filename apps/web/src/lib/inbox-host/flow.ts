import { cookies } from 'next/headers';
import { origin } from '@/lib/inbox-host/config';
import { authorizeReturnPath } from '@/lib/onboarding/outlook-return';

/** Where a sign-in may end: the consent page it came from, or the mailbox page. */
export function returnPath(value: string | null | undefined): string {
  return authorizeReturnPath(value) ?? '/connect';
}

/** `to` is a path on this host, or the absolute URL of a provider's page. */
export function redirectTo(to: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: new URL(to, origin()).href, 'Cache-Control': 'no-store' },
  });
}

type Leg = 'inbox_signin_return' | 'inbox_connect_return';

/** Keep a value in this browser, for this host only, for an hour. */
export async function keepCookie(name: string, value: string): Promise<void> {
  (await cookies()).set(name, value, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: origin().startsWith('https:'), maxAge: 60 * 60,
  });
}

/** Keep the return path while a provider's page is open. */
export const keepReturn = (leg: Leg, path: string) => keepCookie(leg, path);

export async function takeReturn(leg: Leg): Promise<string> {
  const store = await cookies();
  const path = returnPath(store.get(leg)?.value);
  store.delete(leg);
  return path;
}
