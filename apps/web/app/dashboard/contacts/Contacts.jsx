import {notFound} from 'next/navigation';
import {isStaging} from '../calendars/store';
import {bookData} from './book-data';
import Directory from './Directory';

export default async function Contacts({searchParams}) {
  if (!isStaging) notFound();
  const params=await searchParams;
  const data=await bookData(params);
  return <Directory key={[params.review,params.status,...data.connections.map(c=>c.revision)].join('/')} {...data}/>;
}
