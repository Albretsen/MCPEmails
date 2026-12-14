import { redirect, notFound } from 'next/navigation';
import { decryptToken } from '@/lib/crypto';
import { context, path } from './store';
import Panel from './Panel';
import '../../../styles/theme.css';
import './calendar.css';

export default async function Calendars({searchParams}) {
  if(process.env.NEXT_PUBLIC_APP_URL!=='https://staging.mcpemails.com') notFound();
  const ctx = await context();
  if(!ctx) redirect('/login?next='+encodeURIComponent(path));
  const {db,owner,keys}=ctx;
  const params=await searchParams;
  const {data:connections,error}=await db.from('calendar_connections').select('id,account,provider,api_key_id,can_write').match(owner);
  let review=null;
  if(params.review && connections?.length) {
    const {data}=await db.from('calendar_reviews').select('id,connection_id,payload').eq('id',params.review)
      .in('connection_id',connections.map(c=>c.id)).eq('approved',false).gt('expires_at',new Date().toISOString()).maybeSingle();
    if(data) review={id:data.id,connection:data.connection_id,plan:JSON.parse(decryptToken(data.payload))};
  }
  const status=error||params.review&&!review?'error':params.status;
  return <Panel keys={keys} connections={connections??[]} review={review} status={status}/>;
}
