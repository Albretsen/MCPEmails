export const hosts = ['cdav.migadu.com', 'carddav.fastmail.com', 'dav.mailbox.org'];
export const providers = { google: 'Google Contacts', graph: 'Microsoft Outlook', carddav: 'CardDAV' };
export const scope = provider => provider === 'google' ? 'https://www.googleapis.com/auth/contacts.readonly' : 'offline_access Contacts.Read';

export function mayConnect(ctx, key, label, provider) {
  return !!ctx?.operator && ctx.keys.some(k => k.id === key) && Object.hasOwn(providers, provider) &&
    typeof label === 'string' && !!label.trim() && label.length <= 80 && !/[\u0000-\u001f\u007f]/.test(label);
}
export function pendingMatches(ctx, pending, state, provider, now = Date.now()) {
  return !!pending && ['google','graph'].includes(provider) && pending.provider === provider &&
    typeof state === 'string' && !!state && pending.state === state && pending.expires > now &&
    mayConnect(ctx, pending.key, pending.label, provider) && ctx.owner.workspace_id === pending.workspace_id &&
    ctx.owner.user_id === pending.user_id;
}
export function validGrant(provider, token) {
  return !!token?.access_token && !!token.refresh_token &&
    !!token.scope?.split(' ').includes(scope(provider).split(' ').at(-1));
}
