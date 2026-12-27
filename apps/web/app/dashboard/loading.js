/**
 * loading.js: Next.js Suspense fallback for the /dashboard route.
 *
 * Next.js automatically wraps each page segment's data-fetching in a
 * Suspense boundary. This file is the fallback UI shown while the server
 * is executing the async DB queries in page.js (fetchOverviewStats,
 * fetchInboxes, etc.).
 *
 * It renders the full dashboard shell with a shimmer sidebar and an
 * route-specific skeleton so the user sees a visually complete layout
 * with no layout shift when real data arrives.
 *
 * The CSS files are imported here because loading.js renders as a
 * standalone Server Component inside the route segment; layout.js CSS
 * imports are not automatically applied to the fallback.
 */

'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import ContactSkeleton from './contacts/ContactSkeleton';
import CalendarSkeleton from './calendars/CalendarSkeleton';
import './calendars/management.css';
import NewsletterSkeleton from './newsletters/NewsletterSkeleton';
import './newsletters/newsletters.css';
import InvoiceLoading from '../../components/dashboard/InvoiceSkeleton';
import { SkeletonDashboardShell } from '../../components/dashboard/Skeletons';
import '../../styles/dashboard.css';
import '../../styles/invoices.css';
import '../../styles/theme.css';

export default function DashboardLoading() {
  const pathname = usePathname()?.replace(/\/$/, '');
  const t = useTranslations('dashboardChrome');
  return <SkeletonDashboardShell label={t('app.loading')}>
    {pathname === '/dashboard/contacts' ? <ContactSkeleton/> : pathname === '/dashboard/calendars' ? <CalendarSkeleton />
      : pathname === '/dashboard/invoices' ? <InvoiceLoading />
      : pathname === '/dashboard/newsletters' ? <NewsletterSkeleton /> : null}
  </SkeletonDashboardShell>;
}
