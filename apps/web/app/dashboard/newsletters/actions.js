'use server';

// Every action names the workspace of the page it was pressed on, and checks
// membership, role, plan and rollout for it again. Pressing twice is safe: the
// shared code treats a second connect as a reconnect and a second cancel or
// disconnect as nothing left to do.
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { newsletterContext } from '@/lib/newsletters/context';
import { encryptToken } from '@/lib/crypto';
import { invalidateWorkspaceListings, newSignIn, redirectUri, signInCookieOptions, SIGNIN_COOKIE, zoneName } from '@/lib/newsletters/connect';
import { canConnect, connectMethod } from '../../../../../supabase/functions/mcp-server/newsletters/platforms/info.ts';
import { signInUrl } from '../../../../../supabase/functions/mcp-server/newsletters/platforms/oauth.ts';
import {
  cancelNewsletter, connectAccount, disconnectAccount, listConnections, saveSettings, setAppAccess,
} from '../../../../../supabase/functions/mcp-server/newsletters/core.ts';
import { appAllowed, gate, lookChange, refused } from './access.mjs';
import { newsletterPage } from './data.js';

/** Null for somebody signed out, not in this workspace any more, or without newsletters. The dashboard sorts out which. */
export async function loadNewsletters(workspaceId) {
  const data = typeof workspaceId === 'string' && workspaceId ? await newsletterPage(workspaceId) : null;
  if (!data) redirect('/dashboard');
  return data;
}

/** The context for this workspace when the person may do this, else the answer to give. */
async function allowed(workspaceId, options) {
  if (typeof workspaceId !== 'string' || !workspaceId) return { status: 'gone' };
  const context = await newsletterContext(workspaceId);
  const status = gate(context, options);
  return status ? { status } : { context };
}

async function attempt(work) {
  try {
    return await work();
  } catch (error) {
    console.error('[newsletters] action failed:', error instanceof Error ? error.name : 'unknown');
    return { status: 'errFailed' };
  }
}

function connectable(context, platform) {
  return context.policy.platforms.includes(platform) && canConnect(platform, context.deps.env);
}

/** The account "Reconnect" was pressed on. One that is gone must not turn into a second account beside it. */
async function renewable(context, platform, id) {
  if (id === undefined || id === null) return {};
  const found = typeof id === 'string' && id ? await account(context, id) : null;
  return found?.platform.key === platform ? { renew: found.id } : null;
}

export async function connectWithKey(workspaceId, platform, input) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId, { plan: true });
    if (!context) return { status };
    if (!connectable(context, platform) || connectMethod(platform, context.deps.env) === 'signin') return { status: 'gone' };
    const key = typeof input?.key === 'string' ? input.key.trim() : '';
    const secret = typeof input?.secret === 'string' ? input.secret.trim() : '';
    if (!key || key.length > 500 || secret.length > 500 || (connectMethod(platform, context.deps.env) === 'key_and_secret' && !secret)) {
      return { status: 'errKey' };
    }
    const target = await renewable(context, platform, input.renew);
    if (!target) return { status: 'errGone' };
    const answer = await connectAccount(context.deps, context.policy, context.person, {
      platform,
      secret: { kind: 'key', key, ...(secret ? { secret } : {}) },
      canSchedule: context.policy.scheduling && input.canSchedule === true,
      browserZone: zoneName(input.browserZone),
      ...target,
    });
    if (!answer.ok) return refused(answer);
    await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return { status: answer.reconnected ? 'reconnected' : 'connected' };
  });
}

export async function startSignIn(workspaceId, platform, input) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId, { plan: true });
    if (!context) return { status };
    const env = context.deps.env;
    if (!connectable(context, platform) || connectMethod(platform, env) !== 'signin') return { status: 'gone' };
    const clientId = env(`NEWSLETTER_${platform.toUpperCase()}_CLIENT_ID`);
    if (!clientId) return { status: 'errFailed' };
    const target = await renewable(context, platform, input?.renew);
    if (!target) return { status: 'errGone' };
    const signIn = newSignIn({
      platform,
      user: context.person.userId,
      workspace: context.person.workspaceId,
      canSchedule: context.policy.scheduling && input?.canSchedule === true,
      browserZone: zoneName(input?.browserZone),
      ...target,
    }, encryptToken);
    const url = signInUrl(platform, {
      clientId, redirectUri: redirectUri(context.deps.appUrl, platform),
      state: signIn.state, codeChallenge: signIn.codeChallenge,
    });
    (await cookies()).set(SIGNIN_COOKIE, signIn.cookie, signInCookieOptions);
    return { url };
  });
}

async function account(context, id) {
  return (await listConnections(context.deps, context.policy, context.person.workspaceId)).find((a) => a.id === id);
}

/** Only what the person changed, so two people editing different things do not undo each other. */
export async function saveAccount(workspaceId, accountId, input) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId);
    if (!context) return { status };
    if (context.planAllows === false) return { status: 'plan' };
    const current = await account(context, accountId);
    if (!current) return { status: 'errGone' };
    const change = {};
    if (typeof input?.canSchedule === 'boolean') change.canSchedule = context.policy.scheduling && input.canSchedule;
    if (input?.timeZone !== undefined) {
      const zone = zoneName(input.timeZone);
      if (!zone) return { status: 'errFailed' };
      change.timeZone = zone;
    }
    if (input?.look) {
      const look = lookChange(input.look, current.look);
      if (look.field) return { status: 'errFailed', field: look.field };
      if (Object.keys(look.change).length) change.look = look.change;
    }
    if (!Object.keys(change).length) return { status: 'saved' };
    const answer = await saveSettings(context.deps, context.policy, context.person, accountId, change);
    if (!answer.ok) return refused(answer);
    if (change.canSchedule !== undefined) await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return { status: 'saved' };
  });
}

/** The workspace's own AI apps: not the web client's key, not a directory grant. */
function appKeys(context) {
  return context.deps.db.from('api_keys').select('id')
    .eq('workspace_id', context.person.workspaceId)
    .is('kind', null).is('deleted_at', null).is('directory_grant', null);
}

export async function setAccess(workspaceId, accountId, keyId, allow) {
  return attempt(async () => {
    // Taking access away needs no plan.
    const { context, status } = await allowed(workspaceId, { plan: allow === true });
    if (!context) return { status };
    const { data } = await appKeys(context).eq('id', keyId).maybeSingle();
    if (!data || !(await account(context, accountId))) return { status: 'errGone' };
    const answer = await setAppAccess(context.deps, context.person, accountId, keyId, allow === true);
    if (!answer.ok) return refused(answer);
    await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return { status: 'saved' };
  });
}

/**
 * "Apps you connect later". Apps without their own yes or no follow this, so
 * they are first given what they have now: the switch must not change them.
 */
export async function setNewApps(workspaceId, accountId, allow) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId, { plan: allow === true });
    if (!context) return { status };
    const current = await account(context, accountId);
    if (!current) return { status: 'errGone' };
    if (current.newApps === (allow === true)) return { status: 'saved' };
    const { data, error } = await appKeys(context);
    if (error) return { status: 'errFailed' };
    for (const { id } of data) {
      if (Object.hasOwn(current.access, id)) continue;
      const pinned = await setAppAccess(context.deps, context.person, accountId, id, appAllowed(current, id));
      if (!pinned.ok) return refused(pinned);
    }
    const answer = await saveSettings(context.deps, context.policy, context.person, accountId, { newApps: allow === true });
    if (!answer.ok) return refused(answer);
    await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return { status: 'saved' };
  });
}

export async function disconnect(workspaceId, accountId) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId);
    if (!context) return { status };
    const answer = await disconnectAccount(context.deps, context.person, accountId);
    // Gone already: the second press of the same button.
    if (!answer.ok && answer.code !== 'not_connected' && answer.code !== 'not_found') return refused(answer);
    await invalidateWorkspaceListings(context.deps.db, context.person.workspaceId);
    return { status: 'msgDisconnected' };
  });
}

export async function cancelScheduled(workspaceId, newsletterId) {
  return attempt(async () => {
    const { context, status } = await allowed(workspaceId);
    if (!context) return { status };
    let answer;
    try {
      answer = await cancelNewsletter(
        context.deps, context.policy,
        { workspaceId: context.person.workspaceId, userId: context.person.userId, app: null },
        null, newsletterId,
      );
    } catch (error) {
      // It may have reached the platform before it broke.
      console.error('[newsletters] cancel failed:', error instanceof Error ? error.name : 'unknown');
      return { status: 'errUnknownOutcome' };
    }
    if (!answer.ok) return refused(answer);
    // Our question is withdrawn, but nobody could look at the platform.
    return { status: answer.checked === false ? 'msgWithdrawn' : 'msgCancelled' };
  });
}
