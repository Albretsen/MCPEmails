import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { outlookAuthorizeEndpoint, outlookTokenEndpoint } from '@/lib/email-providers/outlook-oauth';
import { recordCalendarAudit, isStaging, context, googleCallback, callback } from '../calendars/store';
import { mayConnect, pendingMatches, scope, validGrant } from './policy.mjs';

export const path = '/dashboard/contacts';
const cookie = provider => '__Host-contacts-' + provider;

export async function save(ctx, key, label, provider, credentials) {
  if (!ctx?.rollout.contact(provider) || !mayConnect(ctx, key, label, provider)) return false;
  const secret = encryptToken(JSON.stringify(credentials));
  const { error } = await ctx.db.from('address_book_connections')
    .insert({...ctx.owner, api_key_id: key, label, provider, secret});
  if (!error) await recordCalendarAudit(ctx, 'address_book_connected');
  return !error;
}

export async function consent(ctx, key, label, provider) {
  const google = provider === 'google';
  const client_id = google ? process.env.GMAIL_CLIENT_ID : process.env.OUTLOOK_CLIENT_ID;
  if (!client_id || !ctx?.rollout.contact(provider) || !mayConnect(ctx, key, label, provider) || provider === 'carddav') return null;
  const state = (google ? 'gcontacts.' : 'contacts.') + randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const pending = { ...ctx.owner, state, verifier, provider, label, key, expires: Date.now() + 600000 };
  (await cookies()).set(cookie(provider), encryptToken(JSON.stringify(pending)), {
    secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600,
  });
  const endpoint = google ? 'https://accounts.google.com/o/oauth2/v2/auth' : outlookAuthorizeEndpoint();
  return endpoint + '?' + new URLSearchParams({
    state, client_id, redirect_uri: google ? googleCallback : callback, scope: scope(provider),
    response_type: 'code', prompt: 'consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ...(google ? { access_type: 'offline' } : {}),
  });
}

export async function contactCallback(request, provider) {
  if (!isStaging) return new NextResponse(null,{status:404});
  const target = new URL(path, process.env.NEXT_PUBLIC_APP_URL);
  target.searchParams.set('status','error');
  const jar = await cookies();
  try {
    const params = new URL(request.url).searchParams;
    const ctx = await context();
    const code = params.get('code');
    const pending = JSON.parse(decryptToken(jar.get(cookie(provider))?.value));
    if (!code || !ctx?.rollout.contact(provider) || !pendingMatches(ctx, pending, params.get('state'), provider)) throw new Error();
    const google = provider === 'google';
    const response = await fetch(google ? 'https://oauth2.googleapis.com/token' : outlookTokenEndpoint(), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        code, code_verifier: pending.verifier, grant_type: 'authorization_code',
        redirect_uri: google ? googleCallback : callback,
        client_id: google ? process.env.GMAIL_CLIENT_ID : process.env.OUTLOOK_CLIENT_ID,
        client_secret: google ? process.env.GMAIL_CLIENT_SECRET : process.env.OUTLOOK_CLIENT_SECRET,
        ...(google ? {} : {scope: scope(provider)}),
      }),
    });
    if (!response.ok) throw new Error();
    const token = await response.json();
    if (validGrant(provider,token) && await save(ctx, pending.key, pending.label, provider, {refresh: token.refresh_token})) {
      target.searchParams.set('status','connected');
    }
  } catch {
    // Do not expose provider tokens or third-party response text.
  }
  const response = NextResponse.redirect(target);
  response.cookies.set(cookie(provider), '', { path:'/', secure:true, httpOnly:true, maxAge:0 });
  return response;
}
