import { notFound } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';
import Review from './Review';

export const metadata = { title: 'Air review', robots: { index: false, follow: false } };

export default function Page() {
  if (!isStaging()) notFound();
  return <Review />;
}
