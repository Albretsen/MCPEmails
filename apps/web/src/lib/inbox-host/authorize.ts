import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { credentialHash, origin, resource } from '@/lib/inbox-host/config';
import { clientIp, findClient, logEvent } from '@/lib/inbox-host/grants';
import { type Html, html, page } from '@/lib/inbox-host/html';
import { listMailboxes, type Mailbox, otherMailboxes, providerButtons } from '@/lib/inbox-host/mailboxes';
import { failure } from '@/lib/inbox-host/pages';
import { currentUser, type SignedInUser, signInUrl } from '@/lib/inbox-host/signin';
import { authorizationResponseUrl } from '@/lib/oauth/authorization-response';
import { redirectUriAllowed, resolveCimdClient } from '@/lib/oauth/cimd';
import { type ClientIdentity, describeClientIdentity } from '@/lib/oauth/client-identity';
import { issueCsrfToken, validateCsrfToken } from '@/lib/oauth/csrf';
import { directoryIds } from '@/lib/oauth/directory';
import { lookupWorkspaceRole, scopesAllowedForRole } from '@/lib/oauth/grant-role';
import { isSafeRedirectScheme } from '@/lib/oauth/redirect-scheme';
import { isValidRedirectUri } from '@/lib/oauth/redirect-uri';
import { validateResourceIndicator } from '@/lib/oauth/resource';
import { consumeStateNonce, storeStateNonce } from '@/lib/oauth/state';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { loadActiveWorkspaceId } from '@/lib/workspace/active';
import { INBOX_SCOPES, type InboxScope } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/**
 * GET and POST /authorize. The page is a plain form: the POST carries the
 * whole request again and nothing in it is trusted, so both methods go
 * through readRequest().
 */

const READ = 'read:email';

const PERMISSIONS: Record<InboxScope, { title: string; detail: string; risky?: boolean }> = {
  'read:email': { title: 'Read mail', detail: 'List, search and read messages. Always on.' },
  'manage:drafts': { title: 'Manage drafts', detail: 'Read, write, change and delete drafts. Nothing is sent.' },
  'manage:folders': { title: 'Organize mail', detail: 'Move, copy, mark and archive messages. Create, rename and delete folders. A folder that holds mail also needs Delete mail.' },
  'send:email': { title: 'Send mail', detail: 'Messages leave from your address and cannot be taken back.', risky: true },
  'delete:email': { title: 'Delete mail', detail: 'Moves messages to Trash or erases them. Off until you tick it. Without it, the app cannot delete messages.', risky: true },
};

interface AuthorizationRequest {
  clientId: string;
  clientName: string;
  identity: ClientIdentity;
  /** Where access is sent, in words. */
  destination: string;
  redirectUri: string;
  state: string;
  challenge: string;
  /** What the app asked for and may have, always with read:email. */
  scopes: InboxScope[];
  /** The request again, for the form and for coming back after signing in. */
  params: Record<string, string>;
}

/** The validated request, or the answer to an invalid one. */
async function readRequest(request: NextRequest, sent: URLSearchParams): Promise<AuthorizationRequest | Response> {
  const get = (name: string) => sent.get(name) ?? '';

  // Until the redirect_uri is known to belong to the client, errors stay here.
  if (!get('client_id')) return failure('The app did not say who it is (client_id is missing).', 400);
  const found = await findClient(createServiceRoleClient(), get('client_id'));
  if (!found) return failure('This app is not known here, has been switched off, or needs a client secret, which is not supported.', 400);
  const { clientId } = found;
  let client = found.row;
  if (!client) {
    if (await checkRateLimit(`inbox:cimd:${clientIp(request) ?? 'unknown'}`, 60, 600_000)) {
      return failure('Too many attempts from your network. Wait a few minutes and try again.', 429);
    }
    const resolved = await resolveCimdClient(clientId);
    if (!resolved.ok) return failure(`This app could not be verified. ${resolved.message}`, 400);
    client = { ...resolved.value, client_type: 'public' };
  }

  const redirectUri = get('redirect_uri') || (client.redirect_uris.length === 1 ? client.redirect_uris[0] : '');
  const registered = found.row
    ? client.redirect_uris.includes(redirectUri) && (!/^https?:/i.test(redirectUri) || await isValidRedirectUri(redirectUri))
    : redirectUriAllowed(clientId, client.redirect_uris, redirectUri);
  if (!registered || !isSafeRedirectScheme(redirectUri)) {
    return failure('The app asked to send you to an address it has not registered (redirect_uri).', 400);
  }

  const state = get('state');
  // Anyone can register an app and send people a link here, so a link alone
  // never moves on to the app's address. The form has shown where it leads.
  const refuse = (error: string, error_description: string) =>
    (request.method === 'POST' ? sendBack(redirectUri, { error, error_description, state }) : failure(error_description, 400));
  if (get('response_type') !== 'code') return refuse('unsupported_response_type', 'response_type must be code.');
  const challenge = get('code_challenge');
  if (!/^[\w-]{43}$/.test(challenge) || (get('code_challenge_method') || 'S256') !== 'S256') {
    return refuse('invalid_request', 'PKCE with an S256 code_challenge is required.');
  }
  const target = validateResourceIndicator(sent.get('resource'), resource());
  if (!target.ok) return refuse(target.error, target.description);

  const allowed = INBOX_SCOPES.filter((scope) => client.scopes_allowed.includes(scope));
  const asked = get('scope').split(/[\s,]+/).filter((scope) => (allowed as string[]).includes(scope));
  const scopes = allowed.filter((scope) => scope === READ || !asked.length || asked.includes(scope));
  if (!scopes.includes(READ)) return refuse('invalid_scope', 'This app may not read mail.');

  const identity = describeClientIdentity({
    clientId, clientName: client.client_name, clientByline: client.client_byline, isCimd: !found.row, redirectUri,
  });
  const where = identity.destinationLabel;
  return {
    clientId, clientName: client.client_name, identity, redirectUri, state, challenge, scopes,
    destination: identity.destinationKind === 'app' ? `the app that opens ${where} links on this device`
      : identity.destinationKind === 'loopback' ? `an app on this device (${where})` : where,
    params: {
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: scopes.join(' '),
      ...(state ? { state } : {}), code_challenge: challenge, code_challenge_method: 'S256', resource: resource(),
    },
  };
}

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

/**
 * Send the person back to the app after the form, always with `iss`.
 *
 * This is a page that moves on by itself, not a redirect: a browser holds
 * every redirect that follows a form post to that page's form-action, so an
 * app whose callback goes on to another origin or opens its own link would be
 * blocked there.
 */
function sendBack(redirectUri: string, params: Record<string, string>): Response {
  const url = authorizationResponseUrl(redirectUri, origin(), params);
  return page(html`<div class="card narrow"><h1>${params.error ? 'Access was not given' : 'Access allowed'}</h1>
<p>Taking you back to the app.</p><a class="btn main" href="${url}">Continue</a></div>`,
  { title: 'Back to the app', headers: { Refresh: `0;url=${url}` } });
}

/** The CSP source for a redirect target. */
export function formTarget(redirectUri: string): string {
  const url = new URL(redirectUri);
  // CSP cannot name an IPv6 host, and a URL host may hold characters that end
  // a CSP value. The scheme alone covers both.
  return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(url.origin) ? url.origin : url.protocol;
}

/** Of `scopes`, what the person's role in the workspace lets them hand over. */
async function grantable(workspaceId: string, userId: string, scopes: InboxScope[]): Promise<string[]> {
  const { role, error } = await lookupWorkspaceRole(createServiceRoleClient(), workspaceId, userId);
  if (error) throw new Error(`workspace role lookup failed: ${error.message}`);
  return scopesAllowedForRole(role, scopes);
}

const returnPath = (ask: AuthorizationRequest, workspace: string | null | undefined) =>
  `/authorize?${new URLSearchParams({ ...ask.params, ...(workspace ? { workspace } : {}) })}`;

const hidden = (values: Record<string, string>) =>
  Object.entries(values).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`);

function whoAsks({ identity, destination }: AuthorizationRequest): Html {
  const { verification, selfReportedName, impersonates } = identity;
  const badge = { verified: 'Verified', local: 'On this device', registered: '', unverified: '' }[verification];
  return html`<p>Access will be sent to <strong>${destination}</strong>${badge && html` <span class="ok">${badge}</span>`}</p>
${identity.sharedPlatform && html`<p class="soft">Only the platform is verified. A third-party integration may receive access.</p>`}
${selfReportedName && html`<p class="soft">Calls itself <strong>${selfReportedName}</strong>. ${
    verification === 'verified' ? 'That name is its own choice. The address above is verified.' : 'MCPEmails has not checked that name.'}</p>`}
${impersonates && html`<p class="warn" role="alert">This app uses the name ${impersonates}, but access would be sent to
${identity.destinationLabel}, which is not an address we know ${impersonates} uses. If you did not expect this, choose Cancel.</p>`}`;
}

/** `form` is what was submitted, when the page is shown again after a problem. */
async function consent(
  request: NextRequest, ask: AuthorizationRequest, user: SignedInUser, wanted: string | null, form?: URLSearchParams, problem?: string, status = 200,
): Promise<Response> {
  const { workspaces } = await listMailboxes(user.id);
  const workspaceId = await loadActiveWorkspaceId(createServiceRoleClient(), user.id, wanted);
  const workspace = workspaces.find(({ id }) => id === workspaceId) ?? workspaces.at(0);
  const mailboxes = workspace?.mailboxes ?? [];
  const usable = mailboxes.some((mailbox) => !mailbox.needsSignIn);
  const scopes = workspace ? await grantable(workspace.id, user.id, ask.scopes) : [];
  const here = returnPath(ask, workspace?.id);
  const name = ask.identity.displayName;

  // An app nobody has checked starts with nothing but reading ticked.
  const trusted = !ask.identity.impersonates && ask.identity.verification !== 'unverified';
  const isOn = (field: string, value: string, byDefault: boolean) => (form ? form.getAll(field).includes(value) : byDefault);
  const mailboxRow = ({ id, address, provider, needsSignIn }: Mailbox) => html`<label class="row">
<input type="checkbox" name="mailbox" value="${id}"${needsSignIn ? html` disabled` : isOn('mailbox', id, trusted) && html` checked`}>
<span>${address}<small>${provider}${needsSignIn && '. Sign in to it again to use it.'}</small></span></label>`;
  const permissionRow = (scope: InboxScope) => html`<label class="row">
<input type="checkbox" name="permission" value="${scope}"${scope === READ ? html` checked disabled` : isOn('permission', scope, trusted && scope !== 'delete:email') && html` checked`}>
<span${PERMISSIONS[scope].risky && html` class="warn"`}>${PERMISSIONS[scope].title}<small>${PERMISSIONS[scope].detail}</small></span></label>`;

  const connect = workspace && !workspace.canConnect
    ? html`<p class="soft">Your role in ${workspace.name} does not let you connect a mailbox. Ask an owner or admin of it.</p>`
    : html`${providerButtons(here)}${otherMailboxes(request)}`;

  if (usable && ask.state) await storeStateNonce(user.id, ask.state);
  const fields = hidden({ ...ask.params, ...(workspace ? { workspace: workspace.id } : {}), ...(usable ? { csrf: await issueCsrfToken(user.id) } : {}) });

  return page(html`<div class="card narrow">
<h1>${usable ? html`Give ${name} access to your mail` : html`Connect a mailbox for ${name}`}</h1>
${problem && html`<p class="warn" role="alert">${problem}</p>`}
${whoAsks(ask)}
<form method="post" action="/signout"><p class="soft">Signed in as <strong>${user.email}</strong>.
<input type="hidden" name="next" value="${here}"><button class="btn link">Use another account</button></p></form>
${workspaces.length > 1 && html`<form method="get" action="/authorize">${hidden(ask.params)}<p><label>Workspace
<select name="workspace">${workspaces.map(({ id, name: label }) => html`<option value="${id}"${id === workspace?.id && html` selected`}>${label}</option>`)}</select></label>
<button class="btn link">Change</button></p></form>`}
${!usable && html`<p>${mailboxes.length
    ? 'Sign in to your mailbox again before an app can use it.'
    : 'No mailbox is connected yet. Sign in to yours to go on.'}</p>${mailboxes.map((mailbox) => html`<p class="soft">${mailbox.address}</p>`)}${connect}`}
<form method="post" action="/authorize">${fields}
${usable && html`<fieldset><legend>Mailboxes</legend>${mailboxes.map(mailboxRow)}</fieldset>
<fieldset><legend>What it may do</legend>${INBOX_SCOPES.filter((scope) => scopes.includes(scope)).map(permissionRow)}</fieldset>
${scopes.length < ask.scopes.length && html`<p class="soft">Your role in ${workspace?.name} only lets you give read access.</p>`}
<button class="btn main" name="decision" value="allow">Allow</button>`}
<button class="btn" name="decision" value="cancel">Cancel</button></form>
${usable && html`<p class="soft">Only the mailboxes you choose are shared. The app never sees how you sign in to them.</p>
<details><summary>Connect or sign in to another mailbox</summary>${connect}</details>`}
</div>`, { title: 'Give access to your mail', formTarget: formTarget(ask.redirectUri), status });
}

export async function consentPage(request: NextRequest): Promise<Response> {
  const sent = new URL(request.url).searchParams;
  const ask = await readRequest(request, sent);
  if (ask instanceof Response) return ask;
  const user = await currentUser();
  if (!user) return redirect(signInUrl(returnPath(ask, sent.get('workspace'))));
  return consent(request, ask, user, sent.get('workspace'));
}

export async function decide(request: NextRequest): Promise<Response> {
  const form = new URLSearchParams(await request.text());
  const ask = await readRequest(request, form);
  if (ask instanceof Response) return ask;
  const { state, redirectUri } = ask;
  if (form.get('decision') !== 'allow') {
    return sendBack(redirectUri, { error: 'access_denied', error_description: 'The request was cancelled.', state });
  }

  const wanted = form.get('workspace');
  const user = await currentUser();
  if (!user) return redirect(signInUrl(returnPath(ask, wanted)));
  const again = (problem: string, status: number) => consent(request, ask, user, wanted, form, problem, status);

  if (!await validateCsrfToken(form.get('csrf') ?? '', user.id) || (state && !await consumeStateNonce(user.id, state))) {
    return again('This page was open too long or was already used. Check your choices and allow again.', 403);
  }

  // Two rules for a mailbox: the person may see it, and it is one that signed
  // in on its provider's own page. The second is read from the row itself.
  const mailboxes = [...new Set(form.getAll('mailbox'))];
  if (!mailboxes.length) return again('Choose at least one mailbox.', 400);
  const workspace = (await listMailboxes(user.id)).workspaces.find(({ id }) => id === wanted);
  const visible = workspace?.mailboxes.map(({ id }) => id) ?? [];
  const eligible = workspace ? await directoryIds(workspace.id, mailboxes.filter((id) => visible.includes(id))) : new Set();
  if (!workspace || !mailboxes.every((id) => eligible.has(id))) {
    return again('One of those mailboxes cannot be used here. Check your choices and allow again.', 409);
  }

  const permissions = form.getAll('permission');
  const scopes = await grantable(workspace.id, user.id, ask.scopes.filter((scope) => scope === READ || permissions.includes(scope)));
  if (!scopes.length) return again('You are no longer a member of this workspace.', 403);

  const service = createServiceRoleClient();
  const code = crypto.randomBytes(32).toString('hex');
  const { error } = await service.from('oauth_auth_codes').insert({
    code_hash: credentialHash(code),
    client_id: ask.clientId,
    workspace_id: workspace.id,
    user_id: user.id,
    client_name: ask.clientName,
    redirect_uri: redirectUri,
    code_challenge: ask.challenge,
    code_challenge_method: 'S256',
    scopes,
    inbox_ids: mailboxes,
    resource: resource(),
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  });
  if (error) {
    console.error('inbox_authorize_insert_error', error.message);
    return again('Something went wrong on our side. Try again.', 500);
  }
  await logEvent(request, 'oauth_code_issued', { client_id: ask.clientId, scopes, inbox_ids: mailboxes, resource: resource() },
    { user_id: user.id, workspace_id: workspace.id });
  return sendBack(redirectUri, { code, state });
}
