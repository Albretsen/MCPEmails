'use client';
import useSWR from 'swr';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { loadCalendarAccounts } from './actions';
import { calendarCopy } from './copy.mjs';
import { managementCopy } from './management-copy.mjs';
import Panel from './Panel';
import CalendarSkeleton from './CalendarSkeleton';

// Sidebar visits keep the shell mounted. OAuth callbacks and review links
// still enter through the server page with their validated query parameters.
export default function CalendarWorkspace({workspace}) {
  const locale = useAppLocale()?.locale ?? 'en';
  const {data, error, mutate} = useSWR(['calendar-accounts', workspace], () => loadCalendarAccounts());
  if (!data && !error) return <CalendarSkeleton/>;
  if (!data) return <main className="page calendar-manager">
    <div className="calendar-main">
      <h1 className="page-title">{calendarCopy(locale).title}</h1>
      <p role="alert">{calendarCopy(locale).discoveryError}</p>
      <button type="button" onClick={() => mutate()}>{managementCopy(locale).reload}</button>
    </div>
  </main>;
  return <Panel {...data} refresh={() => mutate()}/>;
}
