'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes, createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, connect, discover, path, callback, googleCallback, scope, cookie } from './store';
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
    if (!await saveGrants(ctx, connection, form)) return fail();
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
  if (action !== 'upgrade' || connection.can_write || !['graph', 'google'].includes(connection.provider) ||
      !keys.some(k => k.id === connection.api_key_id && k.write)) return fail();
  const url = await consent(owner, connection.provider, connection.api_key_id, true, connection);
  if (!url) return fail();
  redirect(url);
}

async function consent(owner, provider, key, write, connection) {
  const upgrade = !!connection;
  const id = connection?.id;
  const google = provider === 'google';
  const clientId = google ? process.env.GMAIL_CLIENT_ID : process.env.OUTLOOK_CLIENT_ID;
  if (!clientId) return null;
  const state = (google ? 'gcalendar.' : 'calendar.') + randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const pending = {
    state, verifier, key, write, provider, user: owner.user_id, workspace: owner.workspace_id,
    upgradeId: upgrade ? id : null, expires: Date.now() + 600000,
  };
  (await cookies()).set(cookie(provider), encryptToken(JSON.stringify(pending)), {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600,
  });
  const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
  return endpoint + '?' + new URLSearchParams({
    client_id: clientId, redirect_uri: google ? googleCallback : callback, response_type: 'code', prompt: 'consent',
    state, scope: google ? googleScopes(write).join(' ') : scope(write), code_challenge_method: 'S256',
    ...(google ? { access_type: 'offline' } : {}),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ...(upgrade ? {login_hint: connection.account} : {}),
  });
}

export async function startSignIn(provider, key, access) {
  const ctx = await context();
  const write = access === 'write';
  if (!ctx?.operator || !['graph', 'google'].includes(provider) ||
      !ctx.keys.some(k => k.id === key && (!write || k.write))) return null;
  return consent(ctx.owner, provider, key, write, null);
}

export async function addDav(form) {
  const ctx = await context();
  const key = form.get('key');
  const write = form.get('access') === 'write';
  if (!ctx?.operator || !ctx.keys.some(k => k.id === key && (!write || k.write))) return null;
  const credentials = davAccount(form);
  if (!credentials || !(await davCalendars(credentials, customDav).catch(() => null))) return null;
  const account = credentials.user + ' · ' + credentials.host;
  return await connect(ctx, key, write, 'caldav', account, credentials) || null;
}

async function saveGrants(ctx, connection, form) {
  const { db, owner } = ctx;
  const id = connection.id;
  if (connection.grant_revision !== form.get('revision')) return false;
  const calendars = await discover(ctx, connection);
  if (!calendars) return false;
  const grants = requestedGrants(form, calendars, connection.can_write);
  if (!grants) return false;
  const { error } = await db.from('calendar_connections').update({ calendar_grants: grants })
    .match(owner).eq('id', id).eq('grant_revision', connection.grant_revision).select('id').single();
  if (error) return false;
  return true;
}

async function editable(ctx, id) {
  if (!ctx?.operator) return null;
  const { data } = await ctx.db.from('calendar_connections')
    .select('id,api_key_id,provider,can_write,grant_revision')
    .match(ctx.owner).eq('id', id).maybeSingle();
  return data && ctx.keys.some(k => k.id === data.api_key_id) ? data : null;
}

export async function loadCalendars(id, revision) {
  const ctx = await context();
  const connection = await editable(ctx, id);
  if (!connection || connection.grant_revision !== revision) return null;
  return discover(ctx, connection);
}

export async function saveSelection(form) {
  const ctx = await context();
  const connection = await editable(ctx, form.get('id'));
  return !!connection && await saveGrants(ctx, connection, form);
}
