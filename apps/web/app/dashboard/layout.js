import './contacts/directory.css';
import './calendars/management.css';
import './newsletters/newsletters.css';
import './access-feedback.css';
import '../../styles/air/onboarding.css';
import '../../styles/air/dashboard.css';
import '../../components/dashboard/inbox-memory.css';
import '../../styles/air/charts.css';
import '../../styles/air/workspace.css';
import '../../styles/air/dialogs.css';
import '../../styles/air/settings.css';
import '../../styles/air/preferences.css';
import '../../styles/air/billing.css';
import '../../styles/air/overview.css';
import '../../styles/air/mailboxes.css';
import '../../styles/air/keys.css';
import AppLocaleProvider from '../../components/i18n/AppLocaleProvider';
import TaskTab from '@/components/TaskTab';
import SignedOutTab from '@/components/SignedOutTab';

/**
 * Wraps the authenticated dashboard in the client-side locale provider so the
 * app respects the user's language preference (localStorage / browser), without
 * any /nb URL prefix. Auth and session handling are unchanged.
 */
export default function DashboardLayout({ children }) {
  return <AppLocaleProvider><TaskTab /><SignedOutTab />{children}</AppLocaleProvider>;
}
