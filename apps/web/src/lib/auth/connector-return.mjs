// Only reconstruct the internal consent request. /authorize validates the client,
// registered callback, scopes and PKCE again before it can issue any grant.
const fields = ['client_id', 'redirect_uri', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'resource', 'mcpe_entry'];

export function connectorReturn(value) {
  if (typeof value !== 'string' || !value.startsWith('/authorize?') ||
      value.length > 8192 || /[#\x00-\x1f]/.test(value)) return '';
  const input = new URLSearchParams(value.slice('/authorize?'.length));
  if (!input.get('client_id') || !input.get('redirect_uri')) return '';
  const clean = new URLSearchParams();
  for (const key of fields) {
    if (input.getAll(key).length > 1) return '';
    if (input.has(key)) clean.set(key, input.get(key));
  }
  return '/authorize?' + clean;
}

// Fragments keep the nested request out of error-page logs and HTTP referrers.
export function connectorFragment(value) {
  const path = connectorReturn(value);
  return path ? '#resume=' + encodeURIComponent(path) : '';
}

export function connectorLogin(value, login = '/login') {
  const path = connectorReturn(value);
  return path ? login + (login.includes('?') ? '&' : '?') + 'redirect=' + encodeURIComponent(path) : login;
}

// A recovery email can open in another tab. Only a random correlation value
// travels in the email. The browser retains the intent for at most 15 minutes.
// A second reset replaces the first without redirecting it into a different flow.
const cookie = '__Secure-mcpe-recovery';
export function recoveryCallback(origin, value) {
  const callback = origin + '/auth/callback?next=/reset-password';
  const path = connectorReturn(value);
  if (!path || !origin.startsWith('https://')) return callback;
  try {
    const id = crypto.randomUUID();
    const encoded = encodeURIComponent(path);
    if (encoded.length > 3600) return callback;
    document.cookie = cookie + '=' + id + '.' + encoded + '; Max-Age=900; Path=/auth/callback; Secure; SameSite=Lax';
    return callback + '&resume=' + id;
  } catch { return callback; }
}

export function recoveryReturn(params, cookies) {
  const id = params.get('resume');
  if (params.get('next') !== '/reset-password' || !id || !/^[0-9a-f-]{36}$/.test(id)) return '';
  const prefix = cookie + '=' + id + '.';
  const pair = cookies?.split(/;\s*/).find(item => item.startsWith(prefix));
  if (!pair) return '';
  try { return connectorReturn(decodeURIComponent(pair.slice(prefix.length))); }
  catch { return ''; }
}
