import { redirect, notFound } from 'next/navigation';
import { calendarAvailable, path } from './store';
import { calendarData } from './calendar-data';
import Panel from './Panel';

export default async function Calendars({searchParams}) {
  if (!calendarAvailable) notFound();
  const data = await calendarData(await searchParams);
  if (!data) redirect('/login?next=' + encodeURIComponent(path));
  return <Panel {...data}/>;
}
