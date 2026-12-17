import '../../styles/dashboard.css';
import './removal.css';
import AppLocaleProvider from '../../components/i18n/AppLocaleProvider';

export default function DeleteAccountLayout({ children }) {
  return <AppLocaleProvider>{children}</AppLocaleProvider>;
}
