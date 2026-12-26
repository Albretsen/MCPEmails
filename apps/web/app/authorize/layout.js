import '../../styles/air/onboarding.css';
import '../../styles/dashboard.css';
import AuthorizeLocaleProvider from '../../components/i18n/AuthorizeLocaleProvider';
import { requestLanguage } from '@/i18n/request-language';

/**
 * Wraps the OAuth consent screen (/authorize) in the client-side locale
 * provider. Authorization logic is unchanged; this only sets the language,
 * which the first paint takes from the request (Accept-Language).
 */
export default async function AuthorizeLayout({ children }) {
  return <AuthorizeLocaleProvider guessLocale={await requestLanguage()}>{children}</AuthorizeLocaleProvider>;
}
