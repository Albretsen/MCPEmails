import '../../styles/air/auth.css';
import '../../styles/dashboard.css';
import AuthLocaleProvider from '../../components/i18n/AuthLocaleProvider';
import { requestLanguage } from '@/i18n/request-language';

/**
 * Wraps /signup in the client-side locale provider (`?lang=` from a translated
 * marketing page, else localStorage / browser language), and loads
 * dashboard.css for the form design-system styles. The browser language is read
 * from the request, so the form is in it from the first paint.
 */
export default async function SignupLayout({ children }) {
  return <AuthLocaleProvider readLangParam guessLocale={await requestLanguage()}>{children}</AuthLocaleProvider>;
}
