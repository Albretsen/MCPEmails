'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes,createHash } from 'node:crypto';
import { encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, connect, path, callback, scope, cookie } from './store';

export async function manage(form) {
  const ctx = await context();
  const fail = () => redirect(path+'?status=error');
  if (!ctx) return fail();
  const { db, owner, keys } = ctx;
  const action = form.get('action');
  const id = form.get('id');
  if (action === 'disconnect') {
    const {error} = await db.from('calendar_connections').delete().match(owner).eq('id',id).select('id').single();
    if(error) return fail();
    redirect(path);
  }
  if (action === 'approve' || action === 'reject') {
    const {data:c} = await db.from('calendar_connections').select('id,api_key_id').match(owner).eq('id',id).eq('can_write',true).maybeSingle();
    if (!c || !keys.some(k=>k.id===c.api_key_id && k.write)) return fail();
    const reviews = db.from('calendar_reviews');
    const query = action==='approve'?reviews.update({approved:true}):reviews.delete();
    const {error} = await query.eq('connection_id',id).eq('id',form.get('review')).eq('approved',false)
      .gt('expires_at',new Date().toISOString()).select('id').single();
    if(error) return fail();
    redirect(path+'?status='+(action==='approve'?'approved':'rejected'));
  }
  const key = form.get('key');
  const write = form.get('access')==='write';
  if (!keys.some(k=>k.id===key && (!write||k.write))) return fail();
  if (action==='graph') {
    const state = 'calendar.'+randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const pending = {state,verifier,key,write,user:owner.user_id,workspace:owner.workspace_id,expires:Date.now()+600000};
    (await cookies()).set(cookie,encryptToken(JSON.stringify(pending)),{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:600});
    redirect(outlookAuthorizeEndpoint()+'?'+new URLSearchParams({
      client_id:process.env.OUTLOOK_CLIENT_ID,redirect_uri:callback,response_type:'code',prompt:'consent',state,scope:scope(write),
      code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')
    }));
  }
  const host = form.get('host');
  const password = form.get('password');
  const user = String(form.get('user')??'').trim();
  if(action!=='caldav'||!['cdav.migadu.com','caldav.fastmail.com','dav.mailbox.org'].includes(host)||
    !/^[^:\s@]+@[^:\s@]+$/.test(user)||!password||password.length>1024) return fail();
  const probe = await fetch('https://'+host+'/',{method:'PROPFIND',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Basic '+Buffer.from(user+':'+password).toString('base64'),Depth:'0','Content-Type':'application/xml'},
    body:'<propfind xmlns="DAV:"><prop><current-user-principal/></prop></propfind>'}).catch(()=>null);
  if(probe?.status!==207 || !(await probe.text()).includes('current-user-principal') ||
    !await connect(ctx,key,write,'caldav',user+' · '+host,{host,user,password}))return fail();
  redirect(path+'?status=connected');
}
