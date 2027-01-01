import { invalidateGrantListings } from '@/lib/mcp/card-listing';
import 'server-only';
import { stagingReauthorizationKeys } from '../contacts/access.mjs';
import { isAdminEmail } from '@/lib/admin/require-admin';
import {canConnect} from '../provider-setup.mjs';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { calendarEnabled, rolloutMode, getRollout } from '../../../../../supabase/functions/mcp-server/calendar-rollout.ts';
import { googleConnectionsClient } from '../../../../../supabase/functions/mcp-server/google-connections-client.ts';
import {keySnapshot} from '../contacts/key-selection.mjs';
import {calendarTargets,initialGrants} from './permissions.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { CalendarConnectionError, failureDetails, healthFailure, msScope, sharing } from './health.mjs';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canOperateWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookTokenEndpoint } from '@/lib/email-providers/outlook-oauth';
import { davCalendars, graphCalendars, googleCalendars, GoogleCalendarError } from './discovery.mjs';
import { googleScopes } from './providers.mjs';
import { customDav } from './custom-dav';
import { ownedKeys, renewableKeys, usableKeys } from './permissions.mjs';

const appUrl = process.env.NEXT_PUBLIC_APP_URL;
export const calendarAvailable = calendarEnabled(appUrl, process.env.NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE);
export const path = '/dashboard/calendars';
export const callback = process.env.NEXT_PUBLIC_APP_URL + '/auth/outlook/callback';
export const googleCallback = process.env.NEXT_PUBLIC_APP_URL + '/auth/gmail/callback';
export const cookie = provider => '__Host-calendar-' + provider;
export const scope = msScope;
export const configurePath = id => path + '?configure=' + encodeURIComponent(id);

export async function recordCalendarAudit(ctx, kind) {
  return recordWorkspaceAuditEvent(ctx.db, {
    workspaceId: ctx.owner.workspace_id, actorUserId: ctx.owner.user_id, kind,
  });
}

export async function context() {
  if (!calendarAvailable) return null;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspaceId(client, user.id);
  if (!workspace) return null;
  const db = createServiceRoleClient();
  const role = await fetchWorkspaceRole(db, workspace, user.id);
  if (!role) return null;
  const owner = { workspace_id: workspace, user_id: user.id };
  const { data, error } = await ownedKeys(db, owner);
  if (error) throw new Error('Calendar keys unavailable');
  const operator = canOperateWorkspace(role);
  const now = Date.now();
  const [rollout, renewable] = await Promise.all([
    getRollout(db, workspace, rolloutMode(appUrl, process.env.NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE)),
    renewableKeys(db, owner, data, now),
  ]);
  const writable = new Set(data.filter(k => k.scopes?.includes('manage:contacts')).map(k => k.id));
  const keys = usableKeys(data, operator && rollout.writes, now, renewable).map(key => ({
    ...key, contactWrite: operator && rollout.contactWrites && writable.has(key.id),
  }));
  const reauthorizeKeys = stagingReauthorizationKeys(process.env,role,
    !!user.email_confirmed_at && isAdminEmail(user.email),data,now);
  return { owner, keys, operator, db, rollout, reauthorizeKeys };
}

export async function connect(ctx, key, write, provider, account, credentials, replacement = null, sharedCalendars = []) {
  const targets=calendarTargets(ctx,key,write,provider);
  if (!ctx.rollout.calendar(provider, account) || !targets.length) return null;
  const source = ctx.db.from('calendar_connections');
  const seal=()=>encryptToken(JSON.stringify(credentials));
  if (!replacement) {
    const calendar_grants=initialGrants(provider,sharedCalendars,write);
    const rows=targets.map(k=>({...ctx.owner,api_key_id:k.id,provider,account,can_write:write,secret:seal(),calendar_grants}));
    // One statement for the snapshot. Never overwrite another key's existing consent or grants.
    const query=rows.length===1 ? source.insert(rows) :
      source.upsert(rows,{onConflict:'api_key_id,provider,account',ignoreDuplicates:true});
    const {data,error}=await query.select('id,api_key_id');
    if (error || !data?.length) return null;
    await invalidateGrantListings(ctx,data.map(row=>row.api_key_id));
    await recordCalendarAudit(ctx,'calendar_connected');
    return data[0].id;
  }
  if (targets.length!==1) return null;
  // Reconnects and upgrades must stay with the account and key that requested them. A different
  // account selected during provider sign-in must not inherit any prior grants.
  const query = source.update({ secret:seal(), can_write: write, grant_revision: randomUUID() })
      .match(ctx.owner).eq('id', replacement.id).eq('grant_revision', replacement.revision)
      .eq('api_key_id', key).eq('provider', provider).eq('account', account);
  const { data } = await query.select('id').single();
  if (data?.id) await invalidateGrantListings(ctx, [key]);
  if (data?.id) await recordCalendarAudit(ctx, 'calendar_reconnected');
  return data?.id;
}

async function microsoftTokens(write, params, shared = false) {
  const response = await fetch(outlookTokenEndpoint(), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: process.env.OUTLOOK_CLIENT_ID, client_secret: process.env.OUTLOOK_CLIENT_SECRET,
      scope: scope(write, shared), ...params,
    }),
  });
  if (response.status === 429) throw new CalendarConnectionError('rateLimited');
  if (response.status >= 500) throw new CalendarConnectionError('discoveryError');
  if (!response.ok) throw new CalendarConnectionError('expired');
  const token = await response.json();
  if (!token.access_token || !token.scope?.split(' ').includes(scope(write, shared).split(' ')[1])) {
    throw new CalendarConnectionError('permissionDenied');
  }
  return token;
}

async function googleTokens(write, params) {
  const client = googleConnectionsClient(name => process.env[name]);
  if (!client) throw new GoogleCalendarError('googleAuth');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: client.id, client_secret: client.secret, ...params,
    }),
  });
  if (response.status === 429) throw new GoogleCalendarError('rateLimited');
  if (response.status >= 500) throw new GoogleCalendarError('discoveryError');
  if (!response.ok) throw new GoogleCalendarError('googleAuth');
  const token = await response.json();
  const granted = token.scope?.split(' ') ?? [];
  if (!token.access_token || !googleScopes(write).every(value => granted.includes(value))) {
    throw new GoogleCalendarError('googleConsent');
  }
  return token;
}

// Only the server handles encrypted credentials. Return a narrow projection
// of sharing options for the account owner, never the underlying token object.
export function connectionSummary({ secret, ...connection }) {
  if (connection.provider !== 'graph') return connection;
  try {
    const { shared, delegate } = JSON.parse(decryptToken(secret));
    return { ...connection, ...sharing('graph', shared, delegate) };
  } catch {
    return connection;
  }
}

export function paused(ctx, connection) {
  return !ctx.rollout.calendar(connection.provider, connection.account);
}

export async function credentialsFor(ctx, connection) {
  if (paused(ctx, connection)) throw new Error('Calendar temporarily unavailable');
  if (!ctx.operator || !ctx.keys.some(k => k.id === connection.api_key_id)) throw new Error('Unavailable key');
  const { data } = await ctx.db.from('calendar_connections').select('secret')
    .match(ctx.owner).eq('id', connection.id).eq('grant_revision', connection.grant_revision).single();
  if (!data) throw new Error('Unavailable connection');
  return { encrypted:data.secret, credentials:JSON.parse(decryptToken(data.secret)) };
}

export async function inspectConnection(ctx, connection) {
  try {
    const { encrypted, credentials } = await credentialsFor(ctx, connection);
    if (connection.provider === 'caldav') return { calendars: await davCalendars(credentials, customDav) };
    if (!['graph', 'google'].includes(connection.provider)) throw new Error('Unknown provider');
    const issue = connection.provider === 'google' ? googleTokens : microsoftTokens;
    const token = await issue(connection.can_write, {
      grant_type: 'refresh_token', refresh_token: credentials.refresh,
    }, credentials.shared === true);
    if (token.refresh_token) {
      const { error } = await ctx.db.from('calendar_connections')
        .update({ secret: encryptToken(JSON.stringify({...credentials, refresh: token.refresh_token})) })
        .match(ctx.owner).eq('id', connection.id).eq('secret', encrypted);
      if (error) throw new Error('Credential update failed');
    }
    if (connection.provider === 'google') return { calendars: await googleCalendars(token.access_token) };
    return { calendars: await graphCalendars(token.access_token, credentials), delegate: credentials.delegate };
  } catch (error) {
    return { error: failureDetails(error) };
  }
}

export async function discover(ctx, connection) {
  return (await inspectConnection(ctx, connection)).calendars ?? null;
}

export function calendarCallback(request) {
  return finishConsent(request, 'graph');
}

export function googleCalendarCallback(request) {
  return finishConsent(request, 'google');
}

async function finishConsent(request, provider) {
  let reconnecting = false;
  const finish = (id, failure = 'error') => NextResponse.redirect(new URL(
    id ? configurePath(id) + '&status=' + (reconnecting ? 'reconnected' : 'connected') : path + '?status=' + failure, callback));
  let failure = provider === 'google' ? 'googleAuth' : 'error';
  try {
    const jar = await cookies();
    const pending = JSON.parse(decryptToken(jar.get(cookie(provider))?.value ?? ''));

    const params = new URL(request.url).searchParams;
    const ctx = await context();
    if (pending.provider !== provider || pending.state !== params.get('state')) return finish(false, failure);
    jar.set(cookie(provider), '', { httpOnly:true, secure:true, sameSite:'lax', path:'/', maxAge:0 });
    if (provider === 'google' && params.get('error') === 'access_denied') return finish(false, 'googleConsent');
    if (!ctx?.operator || !ctx.rollout.calendar(provider, '') || (pending.write && !ctx.rollout.canWriteCalendar(provider)) || !params.get('code') ||
        pending.expires <= Date.now() || pending.user !== ctx.owner.user_id || pending.workspace !== ctx.owner.workspace_id) return finish(false, failure);
    if (!pending.replacement && !await canConnect(ctx,'calendar',provider)) return finish(false, failure);
    if (pending.snapshot) {
      if (pending.replacement || ctx.keys.length<2) return finish(false);
      pending.key=keySnapshot(ctx.keys);
      if (createHash('sha256').update(pending.key).digest('hex')!==pending.snapshot) return finish(false);
    }
    if (!calendarTargets(ctx,pending.key,pending.write,provider).length) return finish(false);
    if (pending.upgradeId) return finish(false); // Old consent without a bound revision
    reconnecting = !!pending.replacement;
    if (provider === 'google') {
      const token = await googleTokens(pending.write, {
        code: params.get('code'), redirect_uri: googleCallback, code_verifier: pending.verifier, grant_type: 'authorization_code',
      });
      if (!token.refresh_token) return finish(false, 'googleAuth');
      failure = 'googleList';
      const calendars = await googleCalendars(token.access_token);
      const account = calendars.find(c => c.primary)?.id;
      if (!account) return finish(false, failure);
      failure = 'googleSave';
      return finish(await connect(ctx, pending.key, pending.write, provider, account, { refresh: token.refresh_token }, pending.replacement, pending.share ? calendars : []), reconnecting ? 'wrongAccount' : failure);
    }
    const options = sharing(provider, pending.shared, pending.delegate);
    if (!options) return finish(false);
    const token = await microsoftTokens(pending.write, {
      code: params.get('code'), redirect_uri: callback, code_verifier: pending.verifier, grant_type: 'authorization_code',
    }, options.shared);
    if (!token.refresh_token) return finish(false);
    const profile = await fetch('https://graph.microsoft.com/v1.0/me/calendar?$select=id,owner,canEdit', {
      headers: { Authorization: 'Bearer ' + token.access_token }, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    const primary = profile.ok && await profile.json();
    const account = primary?.owner?.address;
    if (!account) return finish(false);
    const id = await connect(ctx, pending.key, pending.write, 'graph', account,
      { refresh: token.refresh_token, ...options }, pending.replacement, pending.share ? [{id:primary.id,primary:true,writable:primary.canEdit===true}] : []);
    return finish(id, reconnecting ? 'wrongAccount' : 'error');
  } catch (error) {
    return finish(false, error instanceof CalendarConnectionError ? healthFailure(error) : failure);
  }
}
