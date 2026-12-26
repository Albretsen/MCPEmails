import { connectorSourceFromAuthorize } from '@/lib/acquisition-context.mjs';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { LoginApp } from '../../../components/auth/LoginApp';
import { CONNECT_INTENT_PARAM, connectIntentSlugShape } from '@/lib/connect/intent-carry.mjs';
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
    const redirectTo =
      typeof params?.redirect === 'string' && params.redirect.startsWith('/')
        ? params.redirect
        : '/dashboard';
    redirect(redirectTo);
  }

  const params = await searchParams;
  const redirectParam = typeof params?.redirect === 'string' ? params.redirect : null;
  const safeRedirect =
    redirectParam?.startsWith('/') &&
    !redirectParam.startsWith('//') &&
    !redirectParam.startsWith('/\\')
      ? redirectParam
      : null;

  // Someone who pressed "Connect IONOS free" and already has an account ends
  // up here. Carry the provider on, shape-checked only (see intent-carry.mjs).
  const connectProvider = connectIntentSlugShape(params?.[CONNECT_INTENT_PARAM]);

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

  return <LoginApp redirectTo={safeRedirect} connectProvider={connectProvider} initialMode={initialMode} emailFirst={emailFirst} />;
}
