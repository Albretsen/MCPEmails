import { NextRequest } from 'next/server';
import { DELETE as removeInbox } from '../../../app/api/inboxes/[id]/route.ts';
import { localeFromAcceptLanguage } from '@/i18n/language-tags.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { fastmailOAuthConfigured } from '@/lib/email-providers/fastmail-oauth';
import { inboxHealth } from '@/lib/inboxes/health';
import { origin } from '@/lib/inbox-host/config';
import { OTHER_MAILBOXES, OTHER_MAILBOXES_HREF } from '@/lib/inbox-host/content/other-mailboxes';
import { NEVER_ASKS, SUPPORT_EMAIL } from '@/lib/inbox-host/content/shared';
import { redirectTo, returnPath } from '@/lib/inbox-host/flow';
import { endGrant, type Grant, listGrants, logEvent } from '@/lib/inbox-host/grants';
import { html, page, type Html } from '@/lib/inbox-host/html';
import { failure } from '@/lib/inbox-host/pages';
import { currentUser, signInUrl } from '@/lib/inbox-host/signin';
import { directoryZohoEnabled } from '@/lib/oauth/directory';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { canManageInboxes, canManageMailbox } from '@/lib/workspace/roles';
import { directoryInbox, isFastmailOAuthInbox } from '../../../../../supabase/functions/mcp-server/directory-inbox.ts';

export type ProviderName = 'Microsoft' | 'Fastmail' | 'Zoho';
export type ProviderSlug = 'outlook' | 'fastmail' | 'zoho';
export interface Mailbox { id: string; address: string; provider: ProviderName; needsSignIn: boolean; canRemove?: boolean }
export interface MailboxWorkspace { id: string; name: string; canConnect: boolean; mailboxes: Mailbox[] }

/** `on`: can this environment sign people in with it? */
export const PROVIDERS: Readonly<Record<ProviderSlug, { name: ProviderName; on: () => boolean }>> = {
  outlook: { name: 'Microsoft', on: () => !!process.env.OUTLOOK_CLIENT_ID },
  fastmail: { name: 'Fastmail', on: () => fastmailOAuthConfigured() },
  zoho: { name: 'Zoho', on: () => directoryZohoEnabled() },
};

/**
 * Eligible mailboxes the person may see, grouped by the workspaces they belong
 * to. As on the main consent page, row level security decides what they may
 * see and the stored credentials, read by the server only, what is eligible.
 * A mailbox that has to be signed in to again is listed, with `needsSignIn`.
 */
export async function listMailboxes(userId: string): Promise<{ workspaces: MailboxWorkspace[] }> {
  const db = await createClient();
  const { data: members } = await db.from('workspace_members').select('workspace_id, role').eq('user_id', userId);
  const roles = new Map((members ?? []).map(({ workspace_id, role }) => [workspace_id, role]));
  if (!roles.size) return { workspaces: [] };

  const [{ data: workspaces }, { data: visible }, { data: stored }] = await Promise.all([
    db.from('workspaces').select('id, display_name').in('id', [...roles.keys()]).is('deleted_at', null).order('created_at'),
    db.from('inboxes').select('id, workspace_id, email_address, provider, status, last_error, visibility, owner_user_id')
      .in('workspace_id', [...roles.keys()]).is('deleted_at', null).order('created_at'),
    createServiceRoleClient().from('inboxes').select('id, provider, imap_host, imap_password, oauth_refresh_token')
      .in('workspace_id', [...roles.keys()]).in('status', ['active', 'error']).is('deleted_at', null).is('parked_at', null),
  ]);
  const eligible = new Map((stored ?? []).filter(directoryInbox).map((row): [string, ProviderName] =>
    [row.id, row.provider === 'outlook' ? 'Microsoft' : isFastmailOAuthInbox(row) ? 'Fastmail' : 'Zoho']));

  return {
    workspaces: (workspaces ?? []).map(({ id, display_name }) => ({
      id, name: display_name, canConnect: canManageInboxes(roles.get(id)),
      mailboxes: (visible ?? []).flatMap((row) => {
        const provider = eligible.get(row.id);
        return provider && row.workspace_id === id ? [{
          id: row.id, address: row.email_address, provider, needsSignIn: inboxHealth(row) !== 'ok',
          canRemove: canManageMailbox(roles.get(id), row, userId),
        }] : [];
      }),
    })),
  };
}

const providerUrl = (slug: string, query: Record<string, string>) => `/auth/${slug}?${new URLSearchParams(query)}`;

const support = html`<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`;

/** "Continue with ..." buttons for the providers configured in this environment. */
export function providerButtons(returnTo: string, workspace?: string): Html {
  const query = { next: returnPath(returnTo), ...(workspace && { workspace }) };
  const on = Object.entries(PROVIDERS).filter(([, provider]) => provider.on());
  return on.length
    ? html`${on.map(([slug, { name }]) => html`<a class="btn" href="${providerUrl(slug, query)}">Continue with ${name}</a>`)}`
    : html`<p class="warn">No mailbox provider can be reached right now. Write to ${support}.</p>`;
}

/** Printed once on a page, below the buttons, in the language the browser asks for. */
export function otherMailboxes(request: NextRequest): Html {
  const locale = localeFromAcceptLanguage(request.headers.get('accept-language')) as keyof typeof OTHER_MAILBOXES | null;
  const { before, link, after } = OTHER_MAILBOXES[locale ?? 'en'];
  return html`<p class="soft" lang="${languageTag(locale ?? 'en')}">${before}<a href="${OTHER_MAILBOXES_HREF}">${link}</a>${after}</p>`;
}

const RETRY = 'The sign-in did not finish, and nothing was connected. Try again.';
const LIMIT = 'Your MCPEmails account already has the number of mailboxes it includes. A free account includes one mailbox, and paid plans include more. Every mailbox on the account counts, also one connected in another MCPEmails product. One has to be removed before you can connect another.';

/** What `/connect?failed=<code>` says. The codes are the callbacks' own; see providers.ts. */
export const FAILURES: Readonly<Record<string, string>> = {
  cancelled: 'You cancelled the sign-in. Nothing was connected.',
  outlook_cancelled: 'You cancelled the sign-in. Nothing was connected.',
  admin_consent_required: 'Your organisation only allows apps that an administrator has approved. Ask your Microsoft 365 administrator to approve MCPEmails, then try again.',
  oauth_error: RETRY, invalid_callback: RETRY, session_expired: RETRY, invalid_state: RETRY, session_mismatch: RETRY,
  redirect_uri_mismatch: RETRY, token_exchange_failed: RETRY, save_failed: RETRY,
  insufficient_role: 'Your role in this workspace does not let you connect this mailbox. Ask an owner or admin of it.',
  outlook_email_missing: 'That Microsoft account has no email address. Sign in with the account that receives your mail.',
  outlook_no_mailbox: 'That Microsoft account has no mailbox. Sign in with the account that receives your mail.',
  zoho_no_mailbox: 'That Zoho account has no mailbox. Sign in with the account that receives your mail.',
  zoho_imap_disabled: 'Zoho does not let other apps read this mailbox. Some Zoho plans leave that out, and it can be turned off in the mailbox settings.',
  fastmail_imap_refused: 'Fastmail signed you in but did not open the mailbox. Try again.',
  outlook_shared_access: 'This is a shared mailbox, and it cannot be signed in to again on this page.',
  inbox_exists_other_provider: 'This address is already connected to your MCPEmails account through a different provider or another MCPEmails product. It was left as it is.',
  inbox_exists_other_login: 'This mailbox is already connected to your MCPEmails account with an app password, in another MCPEmails product. It was left as it is.',
  inbox_owned_by_other: 'Someone else in this workspace has already connected this mailbox.',
  inbox_limit_reached: LIMIT, private_inbox_limit_reached: LIMIT, mailbox_confirmation_required: LIMIT,
  changes_bill: 'Connecting your first mailbox in this workspace changes what its owner pays, so it cannot be done on this page.',
  unavailable: 'That provider cannot be reached right now.',
  other: RETRY,
};

function result(query: URLSearchParams, next: string): Html | false {
  if (query.has('connected')) return html`<p class="ok" role="status">The mailbox is connected.</p>`;
  if (query.has('removed')) return html`<p class="ok" role="status">The mailbox is removed.</p>`;
  if (query.has('disconnected')) return html`<p class="ok" role="status">The app is disconnected.</p>`;
  const code = query.get('failed');
  if (!code) return false;
  const slug = query.get('provider') ?? '';
  const workspace = query.get('workspace');
  const name = Object.hasOwn(PROVIDERS, slug) && PROVIDERS[slug as ProviderSlug].name;
  const text = FAILURES[Object.hasOwn(FAILURES, code) ? code : 'other'];
  return html`<p class="warn" role="alert">${text}${text !== RETRY && html` If you need help, write to ${support}.`}</p>
${code === 'inbox_exists_other_login' && name && html`<p>You can switch it to signing in on ${name}'s own page. It stays the same mailbox in your account, and the other apps that use it keep working.</p>
<a class="btn" href="${providerUrl(slug, { next, switch: '1', ...(workspace && { workspace }) })}">Switch it to ${name} sign-in</a>`}`;
}

export async function connectPage(request: NextRequest): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const next = returnPath(query.get('next'));
  const user = await currentUser();
  if (!user) return redirectTo(signInUrl(next));
  const [{ workspaces }, grants] = await Promise.all([
    listMailboxes(user.id),
    listGrants(createServiceRoleClient(), user.id).catch((error: Error) => { console.error('[inbox-connect]', error.message); return null; }),
  ]);

  const mailbox = ({ id, address, provider, needsSignIn, canRemove }: Mailbox) => html`<div class="mail">
<span>${address}<br><small class="soft">${provider}</small>${needsSignIn && html`
<br><span class="warn">Needs a new sign-in.</span> <a href="${providerUrl(slugOf(provider), { next, mailbox: id })}">Sign in again</a>`}</span>
${canRemove && html`<form method="post" action="/connect/remove"><input type="hidden" name="id" value="${id}"><button class="btn link" aria-label="Remove ${address}">Remove</button></form>`}</div>`;

  return page(html`<h1>Mailboxes</h1>
${result(query, next)}
${next !== '/connect' && html`<p><a href="${next}">Go back to approve the app</a></p>`}
<form method="post" action="/signout"><p class="soft">Signed in as <strong>${user.email}</strong>.
<input type="hidden" name="next" value="${next}"><button class="btn link">Use another account</button></p></form>
${workspaces.map((workspace) => html`<div class="card">${workspaces.length > 1 && html`<h2>${workspace.name}</h2>`}
${workspace.mailboxes.length ? workspace.mailboxes.map(mailbox) : html`<p>No mailbox is connected yet.</p>`}
${workspace.canConnect
    ? html`<h3>Connect a mailbox</h3>${providerButtons(next, workspace.id)}`
    : html`<p class="soft">Your role in this workspace does not let you connect a mailbox.</p>`}</div>`)}
${workspaces.some(({ canConnect }) => canConnect) && otherMailboxes(request)}
${!workspaces.length && html`<p>Your account has no workspace to connect a mailbox to. Write to ${support}.</p>`}
${appsWithAccess(grants, workspaces.flatMap(({ mailboxes }) => mailboxes))}
<p class="soft">You sign in on the provider's own page. ${NEVER_ASKS}</p>`, { title: 'Mailboxes | MCPEmails Mailboxes' });
}

/** Only the connections made on this host. Null when they could not be read. */
function appsWithAccess(grants: Grant[] | null, mailboxes: Mailbox[]): Html {
  const row = ({ id, app, inboxIds, lastUsed }: Grant) => {
    const addresses = mailboxes.filter((mailbox) => inboxIds.includes(mailbox.id)).map(({ address }) => address);
    const day = lastUsed && new Date(lastUsed).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
    return html`<div class="mail"><span>${app}<br><small class="soft">${addresses.join(', ') || 'No mailbox it can use now'}<br>
${day ? `Last used ${day}` : 'Not used yet'}</small></span>
<form method="post" action="/connect/disconnect"><input type="hidden" name="id" value="${id}"><button class="btn link" aria-label="Disconnect ${app}">Disconnect</button></form></div>`;
  };
  return html`<div class="card"><h2>Apps with access</h2>
${!grants ? html`<p class="warn">The list could not be read. Load this page again.</p>`
    : grants.length ? html`<p class="soft">An app loses its access when you disconnect it. Your mailboxes stay connected.</p>${grants.map(row)}`
      : html`<p>No app has access through this site.</p>`}</div>`;
}

const slugOf = (name: ProviderName) =>
  (Object.keys(PROVIDERS) as ProviderSlug[]).find((slug) => PROVIDERS[slug].name === name)!;

/** Asks first, then removes through the main product's own route. */
export async function removeMailbox(request: NextRequest): Promise<Response> {
  const form = new URLSearchParams(await request.text());
  const user = await currentUser();
  if (!user) return redirectTo(signInUrl('/connect'));
  const mailbox = (await listMailboxes(user.id)).workspaces.flatMap(({ mailboxes }) => mailboxes)
    .find(({ id }) => id === form.get('id'));
  const card = (body: Html, status = 200) =>
    page(html`<div class="card narrow">${body}</div>`, { title: 'Remove a mailbox | MCPEmails Mailboxes', status });
  if (!mailbox?.canRemove) {
    return card(html`<h1>That mailbox cannot be removed here</h1><p><a href="/connect">Back to your mailboxes</a></p>`, 404);
  }
  if (form.get('confirm') !== 'yes') {
    return card(html`<h1>Remove ${mailbox.address}?</h1>
<p>This removes it from your whole MCPEmails account, for everyone and every app that uses it there. Emails scheduled to be sent from it are cancelled. Nothing in the mailbox itself changes.</p>
<form method="post" action="/connect/remove"><input type="hidden" name="id" value="${mailbox.id}">
<button class="btn main" name="confirm" value="yes">Remove it</button></form><a class="btn" href="/connect">Keep it</a>`);
  }
  const answer = await removeInbox(
    new NextRequest(`${origin()}/connect/remove`, { method: 'DELETE' }), { params: Promise.resolve({ id: mailbox.id }) });
  if (answer.ok) return redirectTo('/connect?removed=1');
  return card(html`<h1>It was not removed</h1><p>Something went wrong. Try again, or write to ${support}.</p>
<p><a href="/connect">Back to your mailboxes</a></p>`, 500);
}

/** Ends one connection of the person's own, whichever id was posted. */
export async function disconnectApp(request: NextRequest): Promise<Response> {
  const id = new URLSearchParams(await request.text()).get('id');
  const user = await currentUser();
  if (!user) return redirectTo(signInUrl('/connect'));
  const service = createServiceRoleClient();
  try {
    const grant = (await listGrants(service, user.id)).find((one) => one.id === id);
    if (!grant) return redirectTo('/connect');
    if (!await endGrant(service, grant.id)) throw new Error('nothing was ended');
    await logEvent(request, 'oauth_token_revoked', { api_key_id: grant.id }, { user_id: user.id, workspace_id: grant.workspaceId });
    return redirectTo('/connect?disconnected=1');
  } catch (error) {
    console.error('[inbox-connect] app not disconnected:', error instanceof Error ? error.message : String(error));
    return failure('The app was not disconnected. Go back and try again.', 500);
  }
}
