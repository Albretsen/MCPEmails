import { redirect } from 'next/navigation';
import DirectorySetup from '../../../components/auth/DirectorySetup';
import { createClient } from '@/lib/supabase/server';
import { fastmailOAuthConfigured } from '@/lib/email-providers/fastmail-oauth';
import { directoryZohoEnabled } from '@/lib/oauth/directory';

export default async function DirectoryReconnect({ searchParams }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect('/login?next=%2Fauthorize%2Fdirectory');
  const params = await searchParams;
  return <main className="auth-shell"><div className="az-wrap">
    <DirectorySetup returnTo="/authorize/directory" fastmail={fastmailOAuthConfigured()}
      zoho={directoryZohoEnabled()} connected={params.connected === '1'} failed={params.failed === '1'} />
  </div></main>;
}
