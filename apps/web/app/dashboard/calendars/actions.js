'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes, createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, connect, discover, configurePath, path, callback, googleCallback, scope, cookie } from './store';
import { mayReview, requestedGrants } from './permissions.mjs';
import { davCalendars } from './discovery.mjs';
import { davAccount, googleScopes } from './providers.mjs';
import { customDav } from './custom-dav';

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
  if (upgrade && (connection.can_write || !['graph', 'google'].includes(connection.provider))) return fail();
  const key = upgrade ? connection.api_key_id : form.get('key');
  const write = upgrade || form.get('access') === 'write';
  if (!keys.some(k => k.id === key && (!write || k.write))) return fail();
  const provider = upgrade ? connection.provider : action;
  if (provider === 'graph' || provider === 'google') {
    const google = provider === 'google';
    const clientId = google ? process.env.GMAIL_CLIENT_ID : process.env.OUTLOOK_CLIENT_ID;
    if (!clientId) return fail();
    const state = (google ? 'gcalendar.' : 'calendar.') + randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const pending = {
      state, verifier, key, write, provider, user: owner.user_id, workspace: owner.workspace_id,
      upgradeId: upgrade ? id : null, expires: Date.now() + 600000,
    };
    (await cookies()).set(cookie, encryptToken(JSON.stringify(pending)), {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600,
    });
    const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
    redirect(endpoint + '?' + new URLSearchParams({
      client_id: clientId, redirect_uri: google ? googleCallback : callback, response_type: 'code', prompt: 'consent',
      state, scope: google ? googleScopes(write).join(' ') : scope(write), code_challenge_method: 'S256',
      ...(google ? { access_type: 'offline' } : {}),
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      ...(upgrade ? {login_hint: connection.account} : {}),
    }));
  }
  const credentials = davAccount(form);
  if (action !== 'caldav' || !credentials) return fail();
  if (!(await davCalendars(credentials, customDav).catch(() => null))) return fail();
  const account = credentials.user + ' · ' + credentials.host;
  const connectionId = await connect(ctx, key, write, 'caldav', account, credentials);
  if (!connectionId) return fail();
  redirect(configurePath(connectionId) + '&status=connected');
}
