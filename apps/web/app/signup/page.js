import { connectorSourceFromAuthorize } from '@/lib/acquisition-context.mjs';
import '../../styles/theme.css';
import '../../styles/marketing.css';
import '../../styles/dashboard.css';
import { SignupApp } from '../../components/auth/SignupApp';
import {
  CLIENT_INTENT_PARAM,
  CONNECT_INTENT_PARAM,
  clientIntentShape,
  connectIntentSlugShape,
} from '@/lib/connect/intent-carry.mjs';
import { connectorEntry } from '@/lib/oauth/connector-brand';
import { authPageMetadata } from '@/i18n/auth-page-metadata';
import { requestLanguage } from '@/i18n/request-language';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { emailFormLeads } from '@/lib/auth/signin-order.mjs';
import { headers } from 'next/headers';

/** Title and description in the language the visitor was reading (`?lang=`), else the browser's, else English. */
export async function generateMetadata({ searchParams }) {
  return authPageMetadata(await searchParams, 'signup', await requestLanguage());
}

/**
 * /signup: account creation page.
 *
 * Server Component shell: renders the SignupApp Client Component which
 * handles form state, Supabase email/password sign-up, and the
 * "check your email" success state.
 * Middleware redirects already-authenticated users to /dashboard before
 * this page is ever rendered.
 */
export default async function SignupPage({ searchParams }) {
  const params = await searchParams;
  const redirect = typeof params?.redirect === 'string' ? params.redirect : null;
  const safeRedirect =
    redirect?.startsWith('/') &&
    !redirect.startsWith('//') &&
    !redirect.startsWith('/\\')
      ? redirect
      : null;

  // The provider a /connect/<slug> page sent this visitor for. Only its shape
  // is checked here; the dashboard validates it against the registry.
  const connectProvider = connectIntentSlugShape(params?.[CONNECT_INTENT_PARAM]);

  // The AI app this visitor came for (`?client=claude`), carried the same way
  // into the first run; the /onboarding chip starts from it.
  const connectClient = clientIntentShape(params?.[CLIENT_INTENT_PARAM]);

  // Sent here by an AI app's connect flow (/authorize): say which app, from
  // its OAuth redirect_uri or client_id, so the page is not a dead end.
  const authorizing = connectorEntry(safeRedirect);

  // Where Google's sign-in page does not load, the email form comes first.
  const emailFirst = emailFormLeads(countryFromHeaders(await headers()));

  if (safeRedirect?.startsWith('/authorize?')) {
    const entry = new URL('/signup', 'https://mcpemails.com');
    entry.searchParams.set('redirect', safeRedirect);
    if (connectorSourceFromAuthorize(entry) === 'connector_chatgpt') {
      const { noteChatGPTStep } = await import('@/lib/experiments/chatgpt-step');
      await noteChatGPTStep('signup_request');
    }
  }

  return <SignupApp pilot={process.env.AIR_HOME_PILOT === 'enabled' || process.env.AIR_JOURNEY_RELEASE === 'enabled'} redirectTo={safeRedirect} connectProvider={connectProvider} connectClient={connectClient} authorizing={authorizing} emailFirst={emailFirst} />;
}
