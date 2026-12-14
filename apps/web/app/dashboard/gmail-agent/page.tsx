import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { isStaging } from '@/lib/env/app-env';
import Review from './Review';

export const metadata = { title: 'Gmail verification · MCPEmails', robots: { index: false, follow: false } };

export default async function Page() {
  await connection();
  if (!isStaging() || process.env.GMAIL_AGENT_STAGING_ENABLED !== 'true') notFound();
  return <Review />;
}
