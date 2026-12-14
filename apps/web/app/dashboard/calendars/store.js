import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canOperateWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookTokenEndpoint } from '@/lib/email-providers/outlook-oauth';

export const path = '/dashboard/calendars';
export const callback = process.env.NEXT_PUBLIC_APP_URL + '/auth/outlook/callback';
export const cookie = '__Host-calendar';
export const scope = write => 'offline_access Calendars.' + (write ? 'ReadWrite' : 'Read');

export async function context() {
  if (process.env.NEXT_PUBLIC_APP_URL !== 'https://staging.mcpemails.com') return null;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspaceId(client, user.id);
  if (!workspace) return null;
  const db = createServiceRoleClient();
  const role = await fetchWorkspaceRole(db, workspace, user.id);
  const owner = { workspace_id: workspace, user_id: user.id };
  const { data, error } = await db.from('api_keys').select('id,name,key_prefix,scopes,expires_at')
    .eq('workspace_id', workspace).eq('created_by',user.id).is('deleted_at', null);
  if(error) throw new Error('Calendar keys unavailable');
  const keys = data.filter(k => k.scopes.includes('read:email') && (!k.expires_at || Date.parse(k.expires_at)>Date.now()))
    .map(k => ({ id:k.id, label:k.name+' · '+k.key_prefix, write:canOperateWorkspace(role)&&k.scopes.includes('send:email') }));
  return { owner, keys, db };
}

export async function connect(ctx, key, write, provider, account, credentials) {
  if (!ctx.keys.some(k => k.id === key && (!write || k.write))) return false;
  const { error } = await ctx.db.from('calendar_connections').insert({
    ...ctx.owner, api_key_id:key, provider, account, can_write:write,
    secret:encryptToken(JSON.stringify(credentials))
  });
  return !error;
}

export async function calendarCallback(request) {
  const finish = ok => NextResponse.redirect(new URL(path + (ok?'?status=connected':'?status=error'),callback));
  try {
    const jar = await cookies();
    const pending = JSON.parse(decryptToken(jar.get(cookie)?.value ?? ''));
    jar.delete(cookie);
    const params = new URL(request.url).searchParams;
    const ctx = await context();
    if (!ctx || pending.state !== params.get('state') || !params.get('code') ||
        pending.expires <= Date.now() || pending.user !== ctx.owner.user_id || pending.workspace !== ctx.owner.workspace_id) return finish(false);
    const response = await fetch(outlookTokenEndpoint(), { method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      body:new URLSearchParams({client_id:process.env.OUTLOOK_CLIENT_ID,client_secret:process.env.OUTLOOK_CLIENT_SECRET,
        code:params.get('code'),redirect_uri:callback,code_verifier:pending.verifier,grant_type:'authorization_code',scope:scope(pending.write)}) });
    if (!response.ok) return finish(false);
    const token = await response.json();
    if(!token.refresh_token || !token.scope?.split(' ').includes(scope(pending.write).split(' ')[1])) return finish(false);
    const profile = await fetch('https://graph.microsoft.com/v1.0/me/calendar?$select=owner',{headers:{Authorization:'Bearer '+token.access_token},redirect:'error',signal:AbortSignal.timeout(5000)});
    const account = profile.ok && (await profile.json()).owner?.address;
    return finish(account && await connect(ctx,pending.key,pending.write,'graph',account,{refresh:token.refresh_token}));
  } catch { return finish(false); }
}
