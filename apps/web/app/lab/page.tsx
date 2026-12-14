import { notFound, redirect } from 'next/navigation';
import { isStaging } from '@/lib/env/app-env';

export default function Lab() {
  if (!isStaging()) notFound();
  redirect('/lab/air');
}
