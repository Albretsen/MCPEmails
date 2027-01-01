'use server';
import { invalidateGrantListings } from '@/lib/mcp/card-listing';
import {authorizationOptions, canConnect} from '../provider-setup.mjs';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes, createHash } from 'node:crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint } from '@/lib/email-providers/outlook-oauth';
import { recordCalendarAudit, paused, context, connect, discover, credentialsFor, inspectConnection, path, callback, googleCallback, scope, cookie } from './store';
import { delegateLocked, failureDetails, renewDav, sharing } from './health.mjs';
import { calendarTargets, mayRequestConsent, mayReview, requestedGrants, davAccessChange, validDavConfirmation } from './permissions.mjs';
import { davCalendars } from './discovery.mjs';
import { davAccount, googleScopes } from './providers.mjs';
import { googleConnectionsClient } from '../../../../../supabase/functions/mcp-server/google-connections-client.ts';
import { calendarData } from './calendar-data';
import { customDav } from './custom-dav';

export async function loadCalendarAccounts() {
  const data = await calendarData();
  if (!data) redirect('/login?next=' + encodeURIComponent(path));
  return data;
}

export async function manage(form) {
  const ctx = await context();
  const fail = () => redirect(path + '?status=error');
  if (!ctx) return fail();
  const { db, owner, keys } = ctx;
  const action = form.get('action');
  const id = form.get('id');
  if (action === 'disconnect') {
    const { data, error } = await db.from('calendar_connections').delete().match(owner).eq('id', id)
      .eq('grant_revision', form.get('revision')).select('api_key_id').single();
    if (error || !data) return fail();
    await invalidateGrantListings(ctx, [data.api_key_id]);
    await recordCalendarAudit(ctx, 'calendar_disconnected');
    redirect(path + '?status=disconnected');
  }
  if (!ctx.operator) return fail();

  let connection;
  if (['permissions', 'approve', 'reject', 'upgrade', 'downgrade', 'reconnect', 'shared', 'revoke'].includes(action)) {
    const { data } = await db.from('calendar_connections')
      .select('id,api_key_id,provider,account,can_write,grant_revision,calendar_grants')
      .match(owner).eq('id', id).maybeSingle();
    if (!data || !keys.some(k => k.id === data.api_key_id)) return fail();
    if (!['reject','revoke'].includes(action) && paused(ctx, data)) return fail();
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
      if (!ctx.rollout.canWriteCalendar(connection.provider) || !data || !mayReview(connection, keys, JSON.parse(decryptToken(data.payload)), review)) return fail();
    }
    const query = action === 'approve' ? source.update({ approved: true }) : source.delete();
    const { error } = await unexpired(query).select('id').single();
    if (error) return fail();
    await recordCalendarAudit(ctx, action === 'approve' ? 'calendar_approved' : 'calendar_rejected');
    redirect(path + '?status=' + (action === 'approve' ? 'approved' : 'rejected'));
  }
  if (!connection || form.get('revision') !== connection.grant_revision) return fail();
  if (action === 'revoke') {
    const { error } = await db.from('calendar_connections').update({calendar_grants: {}})
      .match(owner).eq('id', id).eq('grant_revision', connection.grant_revision).select('id').single();
    if (error) return fail();
    await invalidateGrantListings(ctx, [connection.api_key_id]);
    await recordCalendarAudit(ctx, 'calendar_permissions_changed');
    redirect(path + '?status=revoked');
  }
  const provider = connection.provider;
  if (!mayRequestConsent(connection, keys, action)) return fail();
  const requested = action === 'shared';
  const previous = provider === 'graph' ? (await credentialsFor(ctx, connection).catch(() => null))?.credentials : {};
  if (!previous) return fail();
  const options = requested ? sharing(provider, true, form.get('delegate') || '') : sharing(provider, previous.shared, previous.delegate);
  if (!options || (requested && delegateLocked(connection) && options.delegate !== previous.delegate)) return fail();
  const write = action === 'upgrade' || (action !== 'downgrade' && connection.can_write);
  if (write && !ctx.rollout.canWriteCalendar(provider)) return fail();
  const url = await consent(owner, provider, connection.api_key_id, write, connection, options);
  if (!url) return fail();
  redirect(url);
}

async function consent(owner, provider, key, write, connection, options, share = false) {
  const google = provider === 'google';
  const clientId = google ? googleConnectionsClient(name => process.env[name])?.id : process.env.OUTLOOK_CLIENT_ID;
  if (!clientId) return null;
  const state = (google ? 'gcalendar.' : 'calendar.') + randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const pending = {
    state, verifier, write, provider, share,
    ...(key.includes(',') ? {snapshot:createHash('sha256').update(key).digest('hex')} : {key}),
    user: owner.user_id, workspace: owner.workspace_id,
    ...options, replacement: connection ? {id: connection.id, revision: connection.grant_revision} : null,
    expires: Date.now() + 600000,
  };
  (await cookies()).set(cookie(provider), encryptToken(JSON.stringify(pending)), {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600,
  });
  const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
  return endpoint + '?' + new URLSearchParams({
    client_id: clientId, redirect_uri: google ? googleCallback : callback, response_type: 'code',
    state, scope: google ? googleScopes(write).join(' ') : scope(write, options.shared), code_challenge_method: 'S256',
    ...authorizationOptions(provider, connection?.account),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
}

export async function startSignIn(provider, key, access, shared = false, delegate = '', share = false) {
  const ctx = await context();
  const write = access === 'write';
  if (!await canConnect(ctx,'calendar',provider) || !ctx?.operator || !['graph', 'google'].includes(provider) || !ctx.rollout.calendar(provider, '') ||
      !calendarTargets(ctx,key,write,provider).length) return null;
  const options = sharing(provider, shared, delegate);
  return options ? consent(ctx.owner, provider, key, write, null, options, share === true && write) : null;
}

export async function addDav(form) {
  const ctx = await context();
  const key = form.get('key');
  const write = form.get('access') === 'write';
  if (!ctx?.operator || !calendarTargets(ctx,key,write,'caldav').length) return {status:'keyUnavailable'};
  const credentials = davAccount(form);
  if (!credentials) return {status:'davInput'};
  const account = credentials.user + ' · ' + credentials.host;
  if ((['custom','nextcloud'].includes(form.get('dav_provider')) && !ctx.rollout.calendarProviders.includes('custom')) ||
      !ctx.rollout.calendar('caldav', account)) return {status:'keyUnavailable'};
  let calendars;
  try {
    calendars = await davCalendars(credentials, customDav);
  } catch (error) {
    return failureDetails(error);
  }
  return await connect(ctx, key, write, 'caldav', account, credentials, null, form.get('share')==='on' ? calendars : []).catch(() => null) || {status:'davSave'};
}

async function saveGrants(ctx, connection, form) {
  const { db, owner } = ctx;
  const id = connection.id;
  if (connection.grant_revision !== form.get('revision')) return false;
  const calendars = await discover(ctx, connection);
  if (!calendars) return false;
  const grants = requestedGrants(form, calendars, ctx.rollout.canWriteCalendar(connection.provider) && connection.can_write, connection.calendar_grants);
  if (!grants) return false;
  const { data, error } = await db.from('calendar_connections').update({ calendar_grants: grants })
    .match(owner).eq('id', id).eq('grant_revision', connection.grant_revision).select('grant_revision,calendar_grants').single();
  if (error) return false;
  await invalidateGrantListings(ctx, [connection.api_key_id]);
  await recordCalendarAudit(ctx, 'calendar_permissions_changed');
  return data;
}

async function editable(ctx, id) {
  if (!ctx?.operator) return null;
  const { data } = await ctx.db.from('calendar_connections')
    .select('id,api_key_id,provider,account,can_write,grant_revision,calendar_grants')
    .match(ctx.owner).eq('id', id).maybeSingle();
  return data && !paused(ctx, data) && ctx.keys.some(k => k.id === data.api_key_id) ? data : null;
}

export async function loadCalendarLists(requests) {
  if (!Array.isArray(requests) || !requests.length || requests.length > 4 ||
      requests.some(r => typeof r?.id !== 'string' || typeof r?.revision !== 'string') ||
      new Set(requests.map(r => r.id)).size !== requests.length) return [];
  const ctx = await context();
  if (!ctx?.operator) return [];
  const {data, error} = await ctx.db.from('calendar_connections')
    .select('id,api_key_id,provider,account,can_write,grant_revision')
    .match(ctx.owner).in('id', requests.map(r => r.id));
  if (error) return [];
  return Promise.all(requests.map(async ({id, revision}) => {
    const connection = data.find(c => c.id === id && c.grant_revision === revision);
    if (!connection || paused(ctx, connection) || !ctx.keys.some(k => k.id === connection.api_key_id)) return null;
    const probe = await inspectConnection(ctx, connection);
    return probe.calendars ?? probe.error;
  }));
}

export async function saveSelection(form) {
  const ctx = await context();
  const connection = await editable(ctx, form.get('id'));
  return !!connection && await saveGrants(ctx, connection, form);
}


export async function reconnectDav(form) {
  const ctx = await context();
  const connection = await editable(ctx, form.get('id'));
  if (form.has('access') || !connection || connection.provider !== 'caldav' || connection.grant_revision !== form.get('revision')) return 'stale';
  try {
    const { credentials } = await credentialsFor(ctx, connection);
    const renewed = renewDav(credentials, form.get('password'));
    if (!renewed) return 'expired';
    await davCalendars(renewed, customDav);
    const saved = await connect(ctx, connection.api_key_id, connection.can_write, 'caldav', connection.account, renewed,
      {id:connection.id, revision:connection.grant_revision});
    return saved ? 'reconnected' : 'stale';
  } catch (error) {
    return failureDetails(error);
  }
}

export async function prepareDavAccess(id, revision, write) {
  const ctx = await context();
  const connection = await editable(ctx, id);
  const binding = davAccessChange(ctx, connection, revision, write);
  if (!binding) return {status:'stale'};
  return {challenge:encryptToken(JSON.stringify({...binding, expires:Date.now() + 120000}))};
}

export async function confirmDavAccess(challenge) {
  let pending;
  try {
    if (typeof challenge !== 'string' || challenge.length > 4096) return {status:'stale'};
    pending = JSON.parse(decryptToken(challenge));
  } catch {
    return {status:'stale'};
  }
  if (pending?.purpose !== 'dav-access') return {status:'stale'};
  const ctx = await context();
  const connection = await editable(ctx, pending.id);
  if (!validDavConfirmation(ctx, connection, pending)) return {status:'stale'};
  const { calendars, error } = await inspectConnection(ctx, connection);
  if (error) return error;
  if (pending.write && !calendars?.some(c => c.writable === true)) return {status:'davReadOnly'};

  // Discovery can take several seconds. Revalidate the owner, workspace, active
  // key, rollout, version and grants again before the conditional update.
  const current = await context();
  const live = await editable(current, pending.id);
  if (!validDavConfirmation(current, live, pending)) return {status:'stale'};
  const { data } = await current.db.from('calendar_connections')
    .update({can_write:pending.write}).match(current.owner)
    .eq('id',pending.id).eq('provider','caldav').eq('account',pending.account)
    .eq('api_key_id',pending.key).eq('grant_revision',pending.revision)
    .eq('can_write',!pending.write).select('id').maybeSingle();
  if (data) {
    await invalidateGrantListings(current, [live.api_key_id]);
    await recordCalendarAudit(current, 'calendar_permissions_changed');
  }
  // The DB rotates the revision and purges old approvals on can_write changes.
  return {status:data ? 'saved' : 'stale'};
}
