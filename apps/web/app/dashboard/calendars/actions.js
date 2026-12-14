'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes, createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { context, connect, discover, credentialsFor, inspectConnection, path, callback, googleCallback, scope, cookie } from './store';
import { connectionHealth, delegateLocked, failureDetails, renewDav, sharing } from './health.mjs';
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
    const { error } = await db.from('calendar_connections').delete().match(owner).eq('id', id)
      .eq('grant_revision', form.get('revision')).select('id').single();
    if (error) return fail();
    redirect(path);
  }
  if (!ctx.operator) return fail();

  let connection;
  if (['permissions', 'approve', 'reject', 'upgrade', 'reconnect', 'shared', 'revoke'].includes(action)) {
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
  if (!connection || form.get('revision') !== connection.grant_revision) return fail();
  if (action === 'revoke') {
    const { error } = await db.from('calendar_connections').update({calendar_grants: {}})
      .match(owner).eq('id', id).eq('grant_revision', connection.grant_revision).select('id').single();
    if (error) return fail();
    redirect(path + '?status=revoked');
  }
  const provider = connection.provider;
  if (!['graph', 'google'].includes(provider) ||
      !keys.some(k => k.id === connection.api_key_id && k.write)) return fail();
  const requested = action === 'shared';
  if ((action === 'upgrade' && connection.can_write) || (requested && provider !== 'graph')) return fail();
  const previous = provider === 'graph' ? (await credentialsFor(ctx, connection).catch(() => null))?.credentials : {};
  if (!previous) return fail();
  const options = requested ? sharing(provider, true, form.get('delegate') || '') : sharing(provider, previous.shared, previous.delegate);
  if (!options || (requested && delegateLocked(connection) && options.delegate !== previous.delegate)) return fail();
  const write = action === 'upgrade' || connection.can_write;
  const url = await consent(owner, provider, connection.api_key_id, write, connection, options);
  if (!url) return fail();
  redirect(url);
}

async function consent(owner, provider, key, write, connection, options) {
  const google = provider === 'google';
  const clientId = google ? process.env.GMAIL_CLIENT_ID : process.env.OUTLOOK_CLIENT_ID;
  if (!clientId) return null;
  const state = (google ? 'gcalendar.' : 'calendar.') + randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const pending = {
    state, verifier, key, write, provider, user: owner.user_id, workspace: owner.workspace_id,
    ...options, replacement: connection ? {id: connection.id, revision: connection.grant_revision} : null,
    expires: Date.now() + 600000,
  };
  (await cookies()).set(cookie(provider), encryptToken(JSON.stringify(pending)), {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600,
  });
  const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
  return endpoint + '?' + new URLSearchParams({
    client_id: clientId, redirect_uri: google ? googleCallback : callback, response_type: 'code', prompt: 'consent',
    state, scope: google ? googleScopes(write).join(' ') : scope(write, options.shared), code_challenge_method: 'S256',
    ...(google ? { access_type: 'offline' } : {}),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ...(connection ? {login_hint: connection.account} : {}),
  });
}

export async function startSignIn(provider, key, access, shared = false, delegate = '') {
  const ctx = await context();
  const write = access === 'write';
  if (!ctx?.operator || !['graph', 'google'].includes(provider) ||
      !ctx.keys.some(k => k.id === key && (!write || k.write))) return null;
  const options = sharing(provider, shared, delegate);
  return options ? consent(ctx.owner, provider, key, write, null, options) : null;
}

export async function addDav(form) {
  const ctx = await context();
  const key = form.get('key');
  const write = form.get('access') === 'write';
  if (!ctx?.operator || !ctx.keys.some(k => k.id === key && (!write || k.write))) return {status:'keyUnavailable'};
  const credentials = davAccount(form);
  if (!credentials) return {status:'davInput'};
  try {
    await davCalendars(credentials, customDav);
  } catch (error) {
    return failureDetails(error);
  }
  const account = credentials.user + ' · ' + credentials.host;
  return await connect(ctx, key, write, 'caldav', account, credentials).catch(() => null) || {status:'davSave'};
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
    .select('id,api_key_id,provider,account,can_write,grant_revision,calendar_grants')
    .match(ctx.owner).eq('id', id).maybeSingle();
  return data && ctx.keys.some(k => k.id === data.api_key_id) ? data : null;
}

export async function loadCalendars(id, revision) {
  const ctx = await context();
  const connection = await editable(ctx, id);
  if (!connection || connection.grant_revision !== revision) return null;
  const probe = await inspectConnection(ctx, connection);
  return probe.calendars ?? probe.error;
}

export async function saveSelection(form) {
  const ctx = await context();
  const connection = await editable(ctx, form.get('id'));
  return !!connection && await saveGrants(ctx, connection, form);
}


export async function checkConnection(id, revision) {
  const ctx = await context();
  const connection = await editable(ctx, id);
  if (!connection || connection.grant_revision !== revision) return {status:'stale'};
  const probe = await inspectConnection(ctx, connection);
  if (probe.error) return probe.error;
  return connectionHealth(connection, probe.calendars, probe.delegate);
}

export async function reconnectDav(form) {
  const ctx = await context();
  const connection = await editable(ctx, form.get('id'));
  if (!connection || connection.provider !== 'caldav' || connection.grant_revision !== form.get('revision')) return 'stale';
  try {
    const { credentials } = await credentialsFor(ctx, connection);
    const renewed = renewDav(credentials, form.get('password'));
    if (!renewed) return 'expired';
    await davCalendars(renewed, customDav);
    const write = connection.can_write || form.get('access') === 'write';
    const saved = await connect(ctx, connection.api_key_id, write, 'caldav', connection.account, renewed,
      {id:connection.id, revision:connection.grant_revision});
    return saved ? 'reconnected' : 'stale';
  } catch (error) {
    return failureDetails(error);
  }
}
