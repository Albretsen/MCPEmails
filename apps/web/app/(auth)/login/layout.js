import AuthLocaleProvider from '../../../components/i18n/AuthLocaleProvider';
import { requestLanguage } from '@/i18n/request-language';

/**
 * /login only: adopt `?lang=` from a translated marketing page's "Sign in"
 * link, so the form and the dashboard after it open in the language the
 * visitor was reading. The (auth) layout's provider still wraps this one and
 * follows it (see AppLocaleProvider.jsx). It is a layout of its own so that
 * /forgot-password and /reset-password keep ignoring the parameter, like every
 * other app URL. Without the parameter the first paint is in the language of
 * the request (Accept-Language).
 */
export default async function LoginLayout({ children }) {
  return <AuthLocaleProvider readLangParam guessLocale={await requestLanguage()}>{children}</AuthLocaleProvider>;
}
