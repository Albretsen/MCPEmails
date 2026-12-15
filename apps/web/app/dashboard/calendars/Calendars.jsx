import { redirect, notFound } from 'next/navigation';
import { isStaging, path } from './store';
import { calendarData } from './calendar-data';
import Panel from './Panel';

export default async function Calendars({searchParams}) {
  if (!isStaging) notFound();
  const data = await calendarData(await searchParams);
  if (!data) redirect('/login?next=' + encodeURIComponent(path));
  return <Panel {...data}/>;
}
