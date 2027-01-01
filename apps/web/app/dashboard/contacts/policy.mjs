import {selectedKeys} from './key-selection.mjs';
export { hosts } from '../../../../../supabase/functions/mcp-server/contacts/carddav-shared.ts';
export const providers = { google: 'Google Contacts', graph: 'Microsoft Outlook', carddav: 'CardDAV', vcf: 'vCard (.vcf)' };
export function scope(provider, options = {}) {
  if (provider === 'google') {
    return [options.write ? 'contacts' : 'contacts.readonly',
      ...(options.directory ? ['directory.readonly'] : []),
      ...(options.other ? ['contacts.other.readonly'] : [])]
      .map(s => 'https://www.googleapis.com/auth/' + s).join(' ');
  }
  if (provider === 'graph') return ['offline_access','openid',options.write ? 'Contacts.ReadWrite' : 'Contacts.Read',
    ...(options.directory ? ['User.ReadBasic.All'] : []),
    ...(options.orgContacts ? ['OrgContact.Read.All'] : [])].join(' ');
  return '';
}

// New Google consents ask for saved contacts only. The organization directory
// and Other Contacts are not part of the Google review. Connections made with
// them earlier keep the permissions they already have.
export function consentOptions(provider, options = {}) {
  return provider === 'google' ? {write: options.write === true} : options;
}

export function mayWrite(ctx, key, provider) {
  if (provider === 'google' && ctx?.rollout?.googleContactWrites === false) return false;
  const keys = selectedKeys(ctx,key);
  return !!ctx?.operator && !!ctx.rollout?.contactWrites && provider !== 'vcf' &&
    ctx.rollout.contact(provider) && keys.length > 0 && keys.every(k => k.contactWrite);
}

export function defaultLabel(provider, rows) {
  const base=providers[provider];
  const used=new Set(rows.map(row=>row.label));
  if (!used.has(base)) return base;
  let n=2;
  while (used.has(base+' '+n)) n++;
  return base+' '+n;
}

export function mayConnect(ctx, key, label, provider) {
  return !!ctx?.operator && selectedKeys(ctx,key).length > 0 && Object.hasOwn(providers, provider) &&
    typeof label === 'string' && !!label.trim() && label.length <= 80 && !/[\u0000-\u001f\u007f]/.test(label);
}
export function pendingMatches(ctx, pending, state, provider, now = Date.now()) {
  return !!pending && ['google','graph'].includes(provider) && pending.provider === provider &&
    typeof state === 'string' && !!state && pending.state === state && pending.expires > now &&
    (!pending.options?.write || mayWrite(ctx,pending.key,provider)) &&
    mayConnect(ctx, pending.key, pending.label, provider) && ctx.owner.workspace_id === pending.workspace_id &&
    ctx.owner.user_id === pending.user_id;
}
export function validGrant(provider, token, options) {
  return !!token?.access_token && !!token.refresh_token &&
    !!scope(provider,options) && scope(provider,options).split(' ').every(s =>
      s === 'offline_access' || s === 'openid' || token.scope?.split(' ').includes(s));
}

export function reviewSummary(ctx, book, plan, id) {
  if (!book?.writes || !book.grant_revision || !id || plan?.reviewId !== id ||
      plan.revision !== book.grant_revision || plan.connectionId !== book.id ||
      !mayWrite(ctx,book.api_key_id,book.provider) || !['create','update','delete'].includes(plan.action)) return null;
  const person = value => typeof value?.name === 'string' && typeof value.email === 'string' && value.email
    ? {name:value.name, email:value.email} : null;
  const before = person(plan.before), after = person(plan.after);
  if ((plan.action !== 'create') !== !!before || (plan.action !== 'delete') !== !!after) return null;
  return {id, action:plan.action, before, after, label:book.label, provider:book.provider,
    key:ctx.keys.find(k => k.id === book.api_key_id).label};
}
