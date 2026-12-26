import { randomBytes } from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import { after, type NextRequest } from 'next/server';
import { loadHasPassword } from '@/lib/accounts/other-accounts';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { stampAcquisitionCountry } from '@/lib/acquisition-country-stamp';
import { connectorSourceFromAuthorize, isNewAccountSignup } from '@/lib/acquisition-context.mjs';
import { deviceClassFromHeaders } from '@/lib/acquisition-device.mjs';
import { stampAcquisitionDevice } from '@/lib/acquisition-device-stamp';
import { mayHaveLinkReset, sendAccountLinkResetNotice } from '@/lib/email/account-link-reset';
import { createResend, isPlausibleAddress } from '@/lib/email/resend';
import { mayUseThisDeployment } from '@/lib/env/app-env';
import { appUrl, credentialHash } from '@/lib/inbox-host/config';
import { SUPPORT_EMAIL } from '@/lib/inbox-host/content/shared';
import { keepReturn, redirectTo, returnPath, takeReturn } from '@/lib/inbox-host/flow';
import { html, page, type Html } from '@/lib/inbox-host/html';
import { checkRateLimit } from '@/lib/rate-limit';
import { clientIpFromHeaders } from '@/lib/sso/audit';
import { isSsoRequiredError, ssoSignInRequired, type SsoEnforcementRpc } from '@/lib/sso/enforcement';
import { isSsoUser } from '@/lib/sso/sign-in';
import { SUPPORT_FROM, SUPPORT_INBOX } from '@/lib/support/emails';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';

/**
 * Signing in on the inbox host: a code by email, or Google. The session
 * cookies belong to this host alone, so a session here and one on
 * mcpemails.com never replace each other.
 */

export interface SignedInUser { id: string; email: string }
type Supabase = Awaited<ReturnType<typeof createClient>>;
type Service = ReturnType<typeof createServiceRoleClient>;

const HOUR = 60 * 60 * 1000;
/** Per hour, counted from the first try. A code lasts an hour, so it can meet two rounds of guesses: 20. */
export const CODES = { address: 5, ip: 10 };
export const ATTEMPTS = { address: 10, ip: 30 };

/** The person signed in on the inbox host, from its own host-only cookies. */
export async function currentUser(): Promise<SignedInUser | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  return user ? { id: user.id, email: user.email ?? '' } : null;
}

/** The sign-in page, returning to `returnTo` (a path on this host) afterwards. */
export function signInUrl(returnTo: string): string {
  return `/signin?next=${encodeURIComponent(returnTo)}`;
}

// ── Pages ───────────────────────────────────────────────────────────────────

const card = (title: string, body: Html, status = 200) =>
  page(html`<div class="card narrow"><h1>${title}</h1>${body}</div>`, { title: `${title} | MCPEmails Mailboxes`, status });

const google = (next: string) =>
  html`<a class="btn" href="/signin/google?next=${encodeURIComponent(next)}">Continue with Google</a>`;

const problemLine = (problem?: string) => problem && html`<p class="warn" role="alert">${problem}</p>`;

function askForAddress(next: string, problem?: string, status = 200): Response {
  return card('Sign in', html`${problemLine(problem)}
<p>Sign in to your MCPEmails account. If you do not have one, this creates it.</p>
<form method="post" action="/signin"><input type="hidden" name="next" value="${next}">
<label for="email">Your email address</label>
<input id="email" name="email" type="email" autocomplete="email" maxlength="254" required>
<button class="btn main">Email me a code</button></form>
${google(next)}
<p class="soft">By signing in you accept the <a href="/terms">terms</a> and the <a href="/privacy">privacy policy</a>.</p>`, status);
}

/** The same page for every address, so it never says whether an account exists. */
function askForCode(email: string, next: string, problem?: string, status = 200): Response {
  const again = html`<input type="hidden" name="email" value="${email}"><input type="hidden" name="next" value="${next}">`;
  return card('Enter your code', html`${problemLine(problem)}
<p>We are sending a code to <strong>${email}</strong>. It works for one hour.</p>
<form method="post" action="/signin/code">${again}
<label for="code">Code</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required>
<button class="btn main">Sign in</button></form>
<form method="post" action="/signin">${again}<button class="btn link">Send a new code</button></form>
<p class="soft"><a href="${signInUrl(next)}">Use another address</a></p>`, status);
}

const support = html`<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;

const refused = (title: string, body: Html, status = 403) =>
  card(title, html`${body}<p><a href="/signin">Back to sign in</a></p>`, status);

const companySignIn = () => refused('Your organisation has its own sign-in',
  html`<p>This address has to sign in to MCPEmails through its organisation's sign-in, which this page does not support. Use another address, or write to ${support}.</p>`);

const notHere = () => refused('This address cannot sign in here', html`<p>This is a test site for a fixed list of addresses.</p>`);

const didNotFinish = () => refused('The sign-in did not finish', html`<p>Nothing was changed. Go back and try again.</p>`, 400);

const tooMany = () => refused('Too many tries', html`<p>Wait an hour and try again, or write to ${support}.</p>`, 429);

/** The person holds the mailbox, but someone else may hold the account. */
const unconfirmedAccount = (email: string, next: string) => refused('This account needs one more check', html`
<p>There is already an MCPEmails account for <strong>${email}</strong>, and nobody has confirmed the address on it. A code cannot open it.</p>
<p>If this is a Google account, continue with Google. That confirms the address. It also signs the account out everywhere and turns off the keys and app connections made before.</p>
${google(next)}<p>If it is not, write to ${support} and we will help you.</p>`);

export async function signInPage(request: NextRequest): Promise<Response> {
  const next = returnPath(new URL(request.url).searchParams.get('next'));
  return await currentUser() ? redirectTo(next) : askForAddress(next);
}

// ── Code by email ───────────────────────────────────────────────────────────

const readForm = async (request: NextRequest) => new URLSearchParams(await request.text());

function readAddress(form: URLSearchParams): string | null {
  const email = (form.get('email') ?? '').trim().toLowerCase();
  return email.length <= 254 && isPlausibleAddress(email) ? email : null;
}

async function limited(request: NextRequest, what: string, email: string, max: typeof CODES): Promise<boolean> {
  const ip = clientIpFromHeaders(request.headers) ?? 'unknown';
  return await checkRateLimit(`inbox:${what}:ip:${ip}`, max.ip, HOUR)
    || await checkRateLimit(`inbox:${what}:to:${credentialHash(email)}`, max.address, HOUR);
}

const enforcementRpc = (service: Service) => service.rpc.bind(service) as unknown as SsoEnforcementRpc;

export async function sendCode(request: NextRequest): Promise<Response> {
  const form = await readForm(request);
  const next = returnPath(form.get('next'));
  const email = readAddress(form);
  if (!email) return askForAddress(next, 'Enter your whole email address.', 400);
  if (await limited(request, 'signin-code', email, CODES)) return tooMany();
  if (await ssoSignInRequired(enforcementRpc(createServiceRoleClient()), email)) return companySignIn();

  // After the answer, so neither its text nor its timing says what happened.
  after(async () => {
    try {
      if (mayUseThisDeployment(email)) await mailCode(email, await newCode(email));
    } catch (error) {
      console.error('[inbox-signin] code not sent:', error instanceof Error ? error.message : String(error));
    }
  });
  return askForCode(email, next);
}

const randomSecret = () => randomBytes(32).toString('base64url');

/**
 * A code Supabase will accept, without Supabase sending mail. `signup` creates
 * an unknown address, and works only while nobody has confirmed the address:
 * verifyCode relies on that. Everyone else gets a `magiclink` code.
 */
async function newCode(email: string): Promise<string> {
  const service = createServiceRoleClient();
  const { admin } = service.auth;
  let { data, error } = await admin.generateLink({ type: 'signup', email, password: randomSecret() });
  // Already now: the code may never be used, and the account is there.
  if (data.user) await noSetupEmails(service, data.user.id);
  if (error?.code === 'email_exists') ({ data, error } = await admin.generateLink({ type: 'magiclink', email }));
  if (error || !data.properties) throw new Error(error?.message ?? 'no code');
  return data.properties.email_otp;
}

export function codeEmail(code: string): { subject: string; text: string; html: string } {
  const lines = [
    'Hi,',
    `Your sign-in code for MCPEmails Mailboxes is ${code}`,
    'Enter it on the page where you asked for it. It works for one hour, and only once.',
    'If you did not ask for a code, ignore this email. Do not give the code to anyone.',
    'MCPEmails',
  ];
  return {
    subject: 'Your sign-in code for MCPEmails Mailboxes',
    text: lines.join('\n\n'),
    html: html`<!DOCTYPE html><html lang="en"><body style="font-family:sans-serif;font-size:15px;line-height:1.5">${
      lines.map((line) => html`<p>${line}</p>`)}</body></html>`.value,
  };
}

async function mailCode(to: string, code: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const { error } = await createResend(key).emails.send({
    from: process.env.ACCOUNT_EMAIL_FROM || SUPPORT_FROM, to, replyTo: SUPPORT_INBOX, ...codeEmail(code),
  });
  if (error) throw new Error(error.message);
}

export async function verifyCode(request: NextRequest): Promise<Response> {
  const form = await readForm(request);
  const next = returnPath(form.get('next'));
  const email = readAddress(form);
  if (!email) return askForAddress(next, 'Enter your whole email address.', 400);
  const token = (form.get('code') ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6,10}$/.test(token)) return askForCode(email, next, 'Enter the digits from the email.', 400);
  if (await limited(request, 'signin-try', email, ATTEMPTS)) return tooMany();

  const supabase = await createClient();
  // Only an address that was unconfirmed until this very code passes the first.
  let { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'signup' });
  const isNew = !error;
  if (error) ({ data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' }));
  if (isSsoRequiredError(error)) return companySignIn();
  if (error?.status === 429) return tooMany();
  if (error || !data.user) return askForCode(email, next, 'That code did not work. Check it, or send a new one.', 400);

  return admit(request, supabase, data.user, next, isNew, async (service, user) =>
    (isNew ? await claimAddress(supabase, service, user) : await addressIsProven(supabase, service, user))
      ? null : unconfirmedAccount(email, next));
}

// ── Google ──────────────────────────────────────────────────────────────────

/**
 * Supabase only returns people to mcpemails.com, so the callback goes there
 * and a redirects() rule, keyed on `inbox=1`, passes it to this host. The PKCE
 * verifier is in a cookie here, so no other host can use the code.
 */
export async function startGoogle(request: NextRequest): Promise<Response> {
  const next = returnPath(new URL(request.url).searchParams.get('next'));
  const { data, error } = await (await createClient()).auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${appUrl()}/auth/callback?inbox=1`, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data.url) return didNotFinish();
  await keepReturn('inbox_signin_return', next);
  return redirectTo(data.url);
}

export async function googleCallback(request: NextRequest): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const next = await takeReturn('inbox_signin_return');
  const code = query.get('code');
  if (!code) return isSsoRequiredError(query.get('error_description')) ? companySignIn() : didNotFinish();

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (isSsoRequiredError(error)) return companySignIn();
  if (error || !data.user) return didNotFinish();

  // The database removed older access if this proved the address for the first
  // time (account_link_reset, a trigger). The notice is owed here as well.
  const { user } = data;
  if (mayHaveLinkReset(user)) after(() => sendAccountLinkResetNotice(createServiceRoleClient(), user.id));
  return admit(request, supabase, user, next, justCreated(user));
}

// ── After either one ────────────────────────────────────────────────────────

/** Created by the sign-in that is finishing now, not by a visit to the main site. */
const justCreated = (user: User) => Date.now() - Date.parse(user.created_at) < 60_000;

/**
 * The refusals of the main site's /auth/callback, then the first-visit steps.
 * Any refusal ends the session, and so does an error on the way.
 */
async function admit(
  request: NextRequest, supabase: Supabase, user: User, next: string, isNew: boolean,
  check?: (service: Service, user: User) => Promise<Response | null>,
): Promise<Response> {
  const service = createServiceRoleClient();
  let refusal: Response | null;
  try {
    if (isSsoUser(user) || await ssoSignInRequired(enforcementRpc(service), user.email)) refusal = companySignIn();
    else if (!mayUseThisDeployment(user.email)) {
      refusal = notHere();
      if (isNewAccountSignup(user.created_at)) await service.auth.admin.deleteUser(user.id);
    } else refusal = await check?.(service, user) ?? null;
    if (!refusal && isNew) await welcome(request, service, user, next);
  } catch (error) {
    console.error('[inbox-signin] refused after an error:', error instanceof Error ? error.message : String(error));
    refusal = didNotFinish();
  }
  if (!refusal) return redirectTo(next);
  await supabase.auth.signOut({ scope: 'local' });
  return refusal;
}

/**
 * The emails in these two groups explain app passwords and link to the main
 * site's setup. No account that starts here may get one.
 */
async function noSetupEmails(service: Service, userId: string): Promise<void> {
  const { error } = await service.from('users')
    .update({ unsubscribed_categories: ['lifecycle', 'activity_summary'] }).eq('id', userId);
  if (error) console.error('[inbox-signin] setup email opt-out failed:', error.message);
}

async function welcome(request: NextRequest, service: Service, user: User, next: string): Promise<void> {
  await noSetupEmails(service, user.id);
  after(async () => {
    const source = connectorSourceFromAuthorize(new URL(`/login?redirect=${encodeURIComponent(next)}`, appUrl()));
    if (source) {
      await service.from('workspaces').update({ acquisition_source: source })
        .eq('owner_id', user.id).is('acquisition_source', null);
    }
    await stampAcquisitionDevice(service, { ownerId: user.id, device: deviceClassFromHeaders(request.headers) });
    await stampAcquisitionCountry(service, { ownerId: user.id, country: countryFromHeaders(request.headers) });
  });
}

// ── Whose account is it? ────────────────────────────────────────────────────
// A sign-up on the main site is not asked to confirm its address, so an account
// can have been opened by someone else, who still knows how to get in. Google
// sign-in handles that in the database: the first proof of the address removes
// all older access (account_link_reset). A code proves the address just as
// well, but nothing here can run that reset, so a code opens an account only
// when there is no older access to remove.

const lower = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

/** The code itself was the first confirmation. Nobody has been signed in before. */
async function claimAddress(supabase: Supabase, service: Service, user: User): Promise<boolean> {
  // An account that waited unconfirmed may have been opened by anyone.
  if (!isNewAccountSignup(user.created_at)) {
    const { error } = await supabase.auth.updateUser({ password: randomSecret() });
    if (error) return false;
  }
  // The same row the database writes when Google proves an address: this one is
  // proven, there is nothing to remove later and no notice to send.
  const { error } = await service.from('account_link_resets')
    .insert({ user_id: user.id, email: lower(user.email), provider: 'email', notified_at: new Date().toISOString() });
  if (error) throw new Error(`address proof not saved: ${error.message}`);
  return true;
}

/** The same questions account_link_reset() asks before it decides nothing is owed. */
async function addressIsProven(supabase: Supabase, service: Service, user: User): Promise<boolean> {
  const { data } = await service.from('account_link_resets').select('id').eq('user_id', user.id).eq('email', lower(user.email)).limit(1);
  if (data?.length) return true;
  const identities = user.identities ?? [];
  if (identities.some(({ provider, identity_data }) => ['google', 'github', 'apple'].includes(provider)
    && lower(identity_data?.email) === lower(user.email) && String(identity_data?.email_verified) === 'true')) return true;
  return identities.length > 0 && identities.every(({ provider }) => provider === 'email')
    && await loadHasPassword(supabase) === false;
}

export async function signOut(request: NextRequest): Promise<Response> {
  const next = (await readForm(request)).get('next');
  await (await createClient()).auth.signOut({ scope: 'local' });
  return redirectTo(next ? signInUrl(returnPath(next)) : '/');
}
