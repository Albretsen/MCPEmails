import {notFound} from 'next/navigation';
import {calendarAvailable} from '../calendars/store';
import {bookData} from './book-data';
import Directory from './Directory.jsx';

export default async function Contacts({searchParams}) {
  if (!calendarAvailable) notFound();
  const params=await searchParams;
  const data=await bookData(params);
  return <Directory key={[params.review,params.status,...data.connections.map(c=>c.revision)].join('/')} {...data}/>;
}
