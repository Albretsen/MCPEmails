import { notFound, redirect } from 'next/navigation';
import { a2aEnabled } from '@/lib/a2a/gate';
import { createClient } from '@/lib/supabase/server';
import Panel from './Panel';

export const dynamic = 'force-dynamic';
export const preferredRegion = 'arn1';
export const metadata = { title: 'A2A · MCPEmails', robots: { index: false, follow: false } };

export default async function Handoffs() {
  if (!a2aEnabled()) notFound();
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/login?redirect=%2Fdashboard%2Fa2a');
  return <Panel />;
}
