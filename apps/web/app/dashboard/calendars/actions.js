'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes, createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, connect, discover, configurePath, path, callback, scope, cookie } from './store';
import { mayReview, requestedGrants } from './permissions.mjs';
import { davHosts, davCalendars } from './discovery.mjs';

export async function manage(form) {
  const ctx = await context();
  const fail = () => redirect(path + '?status=error');
  if (!ctx) return fail();
  const { db, owner, keys } = ctx;
  const action = form.get('action');
  const id = form.get('id');
  if (action === 'disconnect') {
    const { error } = await db.from('calendar_connections').delete().match(owner).eq('id', id).select('id').single();
    if (error) return fail();
    redirect(path);
  }
  if (!ctx.operator) return fail();

  let connection;
  if (['permissions', 'approve', 'reject', 'upgrade'].includes(action)) {
    const { data } = await db.from('calendar_connections')
      .select('id,api_key_id,provider,account,can_write,grant_revision,calendar_grants')
      .match(owner).eq('id', id).maybeSingle();
    if (!data || !keys.some(k => k.id === data.api_key_id)) return fail();
    connection = data;
  }
  if (action === 'permissions') {
    if (connection.grant_revision !== form.get('revision')) return fail();
    const calendars = await discover(ctx, connection);
    if (!calendars) return fail();
    const grants = requestedGrants(form, calendars, connection.can_write);
    if (!grants) return fail();
    const { error } = await db.from('calendar_connections').update({ calendar_grants: grants })
      .match(owner).eq('id', id).eq('grant_revision', connection.grant_revision).select('id').single();
    if (error) return fail();
    redirect(path + '?status=saved');
  }
  if (action === 'approve' || action === 'reject') {
    const review = form.get('review');
    const source = db.from('calendar_reviews');
    const unexpired = query => query.eq('connection_id', id).eq('id', review).eq('approved', false)
      .gt('expires_at', new Date().toISOString());
    if (action === 'approve') {
      const { data } = await unexpired(source.select('payload')).maybeSingle();
      if (!data || !mayReview(connection, keys, JSON.parse(decryptToken(data.payload)))) return fail();
    }
    const query = action === 'approve' ? source.update({ approved: true }) : source.delete();
    const { error } = await unexpired(query).select('id').single();
    if (error) return fail();
    redirect(path + '?status=' + (action === 'approve' ? 'approved' : 'rejected'));
  }
  const upgrade = action === 'upgrade';
  if (upgrade && (connection.can_write || connection.provider !== 'graph')) return fail();
  const key = upgrade ? connection.api_key_id : form.get('key');
  const write = upgrade || form.get('access') === 'write';
  if (!keys.some(k => k.id === key && (!write || k.write))) return fail();
  if (action === 'graph' || upgrade) {
    const state = 'calendar.' + randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const pending = {
      state, verifier, key, write, user: owner.user_id, workspace: owner.workspace_id,
      upgradeId: upgrade ? id : null, expires: Date.now() + 600000,
    };
    (await cookies()).set(cookie, encryptToken(JSON.stringify(pending)), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600,
    });
    redirect(outlookAuthorizeEndpoint() + '?' + new URLSearchParams({
      client_id: process.env.OUTLOOK_CLIENT_ID, redirect_uri: callback, response_type: 'code', prompt: 'consent',
      state, scope: scope(write), code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      ...(upgrade ? {login_hint: connection.account} : {}),
    }));
  }
  const host = form.get('host');
  const password = form.get('password');
  const user = String(form.get('user') ?? '').trim();
  if (action !== 'caldav' || !davHosts.includes(host) || !/^[^:\s@]+@[^:\s@]+$/.test(user) ||
      typeof password !== 'string' || !password || password.length > 1024) return fail();
  const credentials = { host, user, password };
  if (!(await davCalendars(credentials).catch(() => null))) return fail();
  const connectionId = await connect(ctx, key, write, 'caldav', user + ' · ' + host, credentials);
  if (!connectionId) return fail();
  redirect(configurePath(connectionId) + '&status=connected');
}
