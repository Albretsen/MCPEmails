import { markerCookie, readMarker } from '@/lib/mobile/assistant-attempt';
import { cookies, headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { managedMobileReady, mobileOrigin, mobileScheme } from '@/lib/mobile/deployment';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canManageInboxes, fetchWorkspaceRole } from '@/lib/workspace/roles';
import TaskTab from '@/components/TaskTab';
import { MobileSetup } from './MobileSetup';
import './setup.css';
import './MobileInbox.css';

export const dynamic = 'force-dynamic';
export const metadata = { referrer: 'no-referrer' };

// Explicit setup from the app, independent of the first-visit dashboard
// experiment. Only the paired page (or a valid site session) can render.
export default async function Page({ params, searchParams }) {
  const { task } = await params;
  if (!managedMobileReady() || !['assistant', 'inbox', 'return'].includes(task)) notFound();
  const db = await createClient();
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) notFound();
  // Browser signup can also arrive here with an existing session. Do not
  // claim a new account was created or forward credentials to the app.
  if (task === 'return') return <main className="mobile-setup">
    <div className="setup-sheet">
      <h1>Signed in to MCPEmails</h1>
      <p>You’re signed in as {user.email} in this browser. Close this tab and sign in where you started.</p>
    </div>
  </main>;
  const workspace = await resolveActiveWorkspaceId(db, user.id);
  const role = workspace && await fetchWorkspaceRole(db, workspace, user.id);
  if (!role || (task === 'inbox' && !canManageInboxes(role))) notFound();
  const query = await searchParams;
  const marker = task === 'assistant' && readMarker((await cookies()).get(markerCookie)?.value);
  const safari = task === 'assistant' ? !!(marker?.safari && marker.user === user.id && marker.workspace === workspace) : /iPhone|iPad|iPod|Macintosh.*Mobile/i.test((await headers()).get('user-agent') ?? '');
  return <><TaskTab /><MobileSetup initialClient={task === 'assistant' && typeof query.client === 'string' ? query.client : undefined} scheme={mobileScheme()} server={mobileOrigin() + '/api/mcp'} task={task} safari={safari} returned={task === 'inbox' && query.connected === 'outlook'} /></>;
}
