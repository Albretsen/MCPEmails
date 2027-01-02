import { safeReturnPath } from '@/lib/auth/safe-path.mjs';
import { connectorSourceFromAuthorize } from '@/lib/acquisition-context.mjs';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { LoginApp } from '../../../components/auth/LoginApp';
import { CLIENT_INTENT_PARAM, CONNECT_INTENT_PARAM, clientIntentShape, connectIntentSlugShape } from '@/lib/connect/intent-carry.mjs';
import { authPageMetadata } from '@/i18n/auth-page-metadata';
import { requestLanguage } from '@/i18n/request-language';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { emailFormLeads } from '@/lib/auth/signin-order.mjs';
import { headers } from 'next/headers';

/** Title and description in the language the visitor was reading (`?lang=`), else the browser's, else English. */
export async function generateMetadata({ searchParams }) {
  return authPageMetadata(await searchParams, 'login', await requestLanguage());
}

export default async function LoginPage({ searchParams }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (user) {
    const params = await searchParams;
    redirect(safeReturnPath(params?.redirect) ?? '/dashboard');
  }

  const params = await searchParams;
  const safeRedirect = safeReturnPath(params?.redirect);

  // Someone who pressed "Connect IONOS free" and already has an account ends
  // up here. Carry the provider on, shape-checked only (see intent-carry.mjs).
  const connectProvider = connectIntentSlugShape(params?.[CONNECT_INTENT_PARAM]);
  const connectClient = clientIntentShape(params?.[CLIENT_INTENT_PARAM]);

  // `/login?sso=1` (or GET /auth/sso) opens the "Sign in with SSO" form.
  const initialMode = params?.sso === '1' ? 'sso' : 'password';

  if (safeRedirect?.startsWith('/authorize?')) {
    const entry = new URL('/login', 'https://mcpemails.com');
    entry.searchParams.set('redirect', safeRedirect);
    if (connectorSourceFromAuthorize(entry) === 'connector_chatgpt') {
      const { noteChatGPTStep } = await import('@/lib/experiments/chatgpt-step');
      await noteChatGPTStep('login_request');
    }
  }

  // Where Google's sign-in page does not load, the email form comes first.
  const emailFirst = emailFormLeads(countryFromHeaders(await headers()));

  return <LoginApp redirectTo={safeRedirect} connectProvider={connectProvider} connectClient={connectClient} initialMode={initialMode} emailFirst={emailFirst} />;
}
