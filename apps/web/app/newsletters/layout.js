import '../../styles/dashboard.css';
import '../../styles/theme.css';
import AppLocaleProvider from '../../components/i18n/AppLocaleProvider';

/** Like /approvals: not localized by URL, the language is the person's own choice. */
export default function NewslettersLayout({ children }) {
  return <AppLocaleProvider>{children}</AppLocaleProvider>;
}
