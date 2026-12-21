import {notFound} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';
import {createServiceRoleClient} from '@/lib/supabase/service';
import {isAdminEmail} from '@/lib/admin/require-admin';
import {calendarStaging} from '../../../../../supabase/functions/mcp-server/calendar-rollout.ts';
import '../../../styles/admin-board.css';
import '../../../styles/admin-experiments.css';

export const metadata={title:'Google early access',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';

async function reviewer() {
  if (!calendarStaging(process.env.NEXT_PUBLIC_APP_URL) || process.env.APP_ENV!=='staging') notFound();
  const client=await createClient();
  const {data:{user},error}=await client.auth.getUser();
  if (error || !user?.email_confirmed_at ||
    (user.id!==process.env.GOOGLE_EARLY_ACCESS_REVIEWER_ID && !isAdminEmail(user.email))) notFound();
  return user.id;
}

async function decide(form) {
  'use server';
  const actor=await reviewer();
  const action=form.get('decision');
  if (!['approve','pause'].includes(action)) return;
  const approve=action==='approve';
  const query=createServiceRoleClient().from('google_early_access')
    .update(approve ? {approved_at:new Date().toISOString(),approved_by:actor} : {approved_at:null,approved_by:null})
    .eq('id',form.get('id'));
  const {error}=await (approve ? query.is('approved_at',null) : query.eq('approved_at',form.get('approved_at')));
  if (error) throw new Error('Could not update early access.');
  revalidatePath('/admin/early-access');
}

export default async function EarlyAccessPage() {
  await reviewer();
  const db=createServiceRoleClient();
  const {data:rows,error}=await db.from('google_early_access').select('id,user_id,workspace_id,product,requested_at,approved_at')
    .order('approved_at',{nullsFirst:true}).order('requested_at');
  if(error) throw new Error('Could not load requests.');
  const users=rows.length ? await db.from('users').select('id,email').in('id',[...new Set(rows.map(r=>r.user_id))]) : {data:[]};
  const emails=new Map(users.data?.map(u=>[u.id,u.email]));
  return <main className="board">
    <header className="bd-head"><h1>Google early access</h1>
      <p className="bd-head-sub">Approval lets this member connect the selected service in this workspace. Pausing stops new connections and leaves existing ones in place.</p>
    </header>
    <article className="ac-card xp-card">
      {!rows.length ? <p className="xp-note">No requests yet.</p> :
        <table className="ac-table xp-table">
          <thead><tr><th>Member</th><th>Workspace</th><th>Service</th><th>Requested (UTC)</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{rows.map(row=><tr key={row.id}>
            <td>{emails.get(row.user_id) ?? row.user_id}</td>
            <td><code title={row.workspace_id}>{row.workspace_id.slice(0,8)}</code></td>
            <td>{row.product==='calendar'?'Google Calendar':'Google Contacts'}</td>
            <td>{new Date(row.requested_at).toISOString().slice(0,16).replace('T',' ')}</td>
            <td>{row.approved_at?'Approved':'Pending'}</td>
            <td><form action={decide}>
              <input type="hidden" name="id" value={row.id}/>
              <input type="hidden" name="approved_at" value={row.approved_at ?? ''}/>
              <button className={row.approved_at?'btn btn-ghost':'btn btn-primary'} name="decision"
                value={row.approved_at?'pause':'approve'}>{row.approved_at?'Pause':'Approve'}</button>
            </form></td>
          </tr>)}</tbody>
        </table>}
    </article>
  </main>;
}
