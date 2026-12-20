import { mayWrite } from './policy.mjs';
import { calendarStaging } from '../../../../../supabase/functions/mcp-server/calendar-rollout.ts';

// Unlike normal access settings, this rehearsal requires a currently active key.
export function stagingReauthorizationKeys(env,role,verifiedAdmin,ownedKeys,now) {
  if (!calendarStaging(env.NEXT_PUBLIC_APP_URL) || env.APP_ENV !== 'staging' ||
      env.NEXT_PUBLIC_APP_ENV !== 'staging' || role !== 'owner' || !verifiedAdmin) return new Set();
  return new Set(ownedKeys.filter(k => !k.expires_at || Date.parse(k.expires_at) > now).map(k => k.id));
}

export function mayReauthorize(ctx,provider,key,write) {
  if (provider === 'graph') {
    return !!ctx?.operator && !!ctx.rollout.contact(provider) && ctx.keys.some(k => k.id === key) &&
      (write === false || (write === true && mayWrite(ctx,key,provider)));
  }
  if (!write) return false;
  return provider === 'google' && ctx?.reauthorizeKeys?.has(key) === true && mayWrite(ctx,key,provider);
}

export function accessChange(ctx,book,revision,mode) {
  if (!ctx?.operator || !book || !revision || book.grant_revision !== revision ||
      !['google','graph','carddav'].includes(book.provider)) return false;
  if (mode === 'reauthorize') return mayReauthorize(ctx,book.provider,book.api_key_id,book.writes);
  if (mode === 'read') return book.writes === true;
  return mode === 'edit' && book.writes === false && mayWrite(ctx,book.api_key_id,book.provider);
}

// Old connections have a user-assigned label, not a provider account ID.
// Compare provider-owned identifiers across consent, never names or addresses.
export async function accountProof(provider,token,kind,send = fetch) {
  async function get(url) {
    const res = await send(url,{headers:{authorization:'Bearer '+token},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if (!res.ok) return null;
    return res.json();
  }
  const proof = (type,id) => typeof id === 'string' && id && id.length < 1024 ? {kind:type,id} : null;
  if (provider === 'google') {
    const root = 'https://people.googleapis.com/v1/people/me';
    if (!kind || kind === 'person') {
      const person = await get(root+'?personFields=metadata');
      const id = person?.resourceName;
      if (/^people\/[0-9]+$/.test(id)) return proof('person',id);
      if (kind) return null;
    }
    const list = await get(root+'/connections?personFields=metadata&sources=READ_SOURCE_TYPE_CONTACT&pageSize=1');
    return proof('contact',list?.connections?.[0]?.resourceName);
  }
  if (provider !== 'graph') return null;
  // Empty Outlook accounts have neither a contact nor a child folder.
  // Bind consent to the Microsoft-issued subject, never a display name.
  if (!kind || kind === 'subject') {
    const identity = await get('https://graph.microsoft.com/oidc/userinfo');
    const subject = proof('subject',identity?.sub);
    if (subject || kind) return subject;
  }
  const root = 'https://graph.microsoft.com/v1.0/me/';
  if (!kind || kind === 'parent') {
    const list = await get(root+'contacts?$select=parentFolderId&$top=1');
    const parent = list?.value?.[0]?.parentFolderId;
    if (parent || kind) return proof('parent',parent);
  }
  const folders = await get(root+'contactFolders?$select=id&$top=1');
  return proof('folder',folders?.value?.[0]?.id);
}

export function upgradeOptions(credentials, write = true) {
  return {write, directory:credentials.directory === true, other:credentials.other === true,
    folders:credentials.folders === true, orgContacts:credentials.orgContacts === true};
}
