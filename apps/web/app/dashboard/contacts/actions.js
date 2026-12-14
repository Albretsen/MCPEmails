'use server';
import { redirect } from 'next/navigation';
import { context, recordCalendarAudit } from '../calendars/store';
import { path, save, consent } from './store';
import { hosts, mayConnect } from './policy.mjs';

async function authenticate(host, user, password) {
  if (!hosts.includes(host) || !/^[^\s@:]+@[^\s@]+$/.test(user) || user.length > 254 ||
      !password || password.length > 512) return false;
  const response = await fetch('https://' + host + '/', {
    method: 'PROPFIND', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: {
      Depth:'0', 'Content-Type':'application/xml',
      Authorization:'Basic ' + Buffer.from(user + ':' + password).toString('base64'),
    },
    body: '<propfind xmlns="DAV:"><prop><current-user-principal/></prop></propfind>',
  });
  return response.status === 207 && /current-user-principal[\s>][\s\S]*?<(?:\w+:)?href[ >]/i.test(await response.text());
}

export async function manageContacts(form) {
  const ctx = await context();
  const get = name => String(form.get(name) ?? '');
  const key = get('key'), provider = get('provider'), label = get('label').trim();
  let destination;
  if (ctx && get('disconnect')) {
    const {data} = await ctx.db.from('address_book_connections').delete()
      .match(ctx.owner).eq('id',get('disconnect')).select('id').single();
    if (data) {
      await recordCalendarAudit(ctx, 'address_book_disconnected');
      destination = path + '?status=disconnected';
    }
  } else if (ctx?.rollout.contact(provider) && mayConnect(ctx,key,label,provider)) {
    if (provider === 'carddav') {
      const host = get('host'), user = get('user').trim(), password = get('password');
      if (await authenticate(host,user,password).catch(() => false) &&
          await save(ctx,key,label,provider,{host,user,password})) destination = path + '?status=connected';
    } else {
      destination = await consent(ctx,key,label,provider);
    }
  }
  redirect(destination || path + '?status=error');
}
