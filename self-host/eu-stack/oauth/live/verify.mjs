// Operator-only. Endpoints are fixed. Only the separate persistent service
// supplies a sink for a verified refresh credential. Never retain access tokens.
import { createHash, randomBytes } from 'node:crypto';

export const host = 'eu-staging.mcpemails.com';
const origin = 'https://' + host;
const google = 'https://www.googleapis.com/auth/';
const graph = 'https://graph.microsoft.com/';
const microsoft = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
const providers = {
  gmail: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email', google + 'gmail.metadata'],
    identity: 'https://openidconnect.googleapis.com/v1/userinfo',
    mailbox: 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress',
  },
  outlook: {
    authorize: microsoft + 'authorize',
    token: microsoft + 'token',
    scopes: ['offline_access', graph + 'User.Read', graph + 'Mail.ReadBasic'],
    identity: graph + 'v1.0/me?$select=id,mail,userPrincipalName',
    mailbox: graph + 'v1.0/me/mailFolders/inbox?$select=id',
  },
};

function requireValid(condition) {
  if (!condition) throw new Error('Check failed');
}
const opaque = () => randomBytes(32).toString('base64url');
const present = value => typeof value === 'string' && value.length > 0;
const cookie = '__Host-eu-proof';

// Only locally defined labels can reach the operator. Never include upstream
// messages, response bodies, authorization codes or actual grant values.
class GrantFailure extends Error {}
function checkGrant(grant, provider) {
  requireValid(present(grant.access_token) && grant.token_type?.toLowerCase() === 'bearer');
  // Inspect actual grants before using the bearer. Dedicated clients only.
  if (!present(grant.scope)) throw new GrantFailure('scope-absent');
  const scopes = new Set(grant.scope.trim().split(/\s+/).map(scope => {
    if (provider === 'gmail') return scope === google + 'userinfo.email' ? 'email' : scope;
    if (scope === 'User.Read' || scope === 'Mail.ReadBasic') return graph + scope;
    return scope;
  }));
  const allowed = providers[provider].scopes;
  for (const scope of scopes) {
    if (!allowed.includes(scope)) {
      throw new GrantFailure(['openid', 'profile', 'email'].includes(scope) ? 'extra-identity' : 'extra-permission');
    }
  }
  for (const scope of allowed) if (scope !== 'offline_access' && !scopes.has(scope)) throw new GrantFailure('missing-permission');
}

function client({ provider, clientId, clientSecret, email }, spec, send, step) {
  async function request(url, options) {
    const response = await send(url, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok && url === spec.token) {
      // Outages and rate limits must never erase a usable refresh grant.
      requireValid(response.status === 400 || response.status === 401);
      const error = (await response.json().catch(() => null))?.error;
      const known = ['invalid_client', 'invalid_grant', 'invalid_scope', 'invalid_request', 'unauthorized_client'];
      throw new GrantFailure(known.includes(error) ? error : 'provider-refused');
    }
    requireValid(response.ok);
    return response.json();
  }
  async function token(fields) {
    const grant = await request(spec.token, {
      method: 'POST',
      body: new URLSearchParams({ client_id: clientId, ...(clientSecret && { client_secret: clientSecret }), ...fields }),
    });
    checkGrant(grant, provider);
    return grant;
  }
  async function probe(accessToken, expectedSubject) {
    const headers = { Authorization: 'Bearer ' + accessToken };
    const gmail = provider === 'gmail';
    const subject = await step(expectedSubject ? 'refreshed-identity' : 'identity', async () => {
      const profile = await request(spec.identity, { headers });
      const id = gmail ? profile.sub : profile.id;
      const address = gmail ? profile.email : profile.mail || profile.userPrincipalName;
      requireValid(present(id) && present(address));
      if (address.toLowerCase() !== email.toLowerCase() || (expectedSubject && id !== expectedSubject) ||
          (gmail && profile.email_verified !== true)) throw new GrantFailure('identity-mismatch');
      return id;
    });
    await step(expectedSubject ? 'refreshed-mailbox' : 'mailbox', async () => {
      const mailbox = await request(spec.mailbox, { headers });
      requireValid(gmail ? mailbox.emailAddress?.toLowerCase() === email.toLowerCase() : present(mailbox.id));
    });
    return subject;
  }
  const refresh = refreshToken => step('refresh', () => token({
    grant_type: 'refresh_token', refresh_token: refreshToken,
    ...(provider === 'outlook' && { scope: spec.scopes.join(' ') }),
  }));
  return { token, refresh, probe };
}

async function verify(config, spec, redirect, code, verifier, send, step) {
  const { provider } = config;
  const { token, refresh, probe } = client(config, spec, send, step);
  const grant = await step('exchange', async () => {
    const issued = await token({
      grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier,
      ...(provider === 'outlook' && { scope: spec.scopes.join(' ') }),
    });
    if (!present(issued.refresh_token)) throw new GrantFailure('refresh-absent');
    return issued;
  });
  const subject = await probe(grant.access_token);
  const refreshed = await refresh(grant.refresh_token);
  await probe(refreshed.access_token, subject);
  return { subject, refreshToken: refreshed.refresh_token || grant.refresh_token };
}

// The worker pins the stored subject as well as the configured email. Save
// validated token rotation before a later transient profile failure can lose it.
export async function rotateGrant(config, saved, saveRotation, send = fetch) {
  const spec = providerSpec(config);
  const { refresh, probe } = client(config, spec, send, (_, run) => run());
  try {
    const next = await refresh(saved.refreshToken);
    if (present(next.refresh_token)) saveRotation(next.refresh_token);
    await probe(next.access_token, saved.subject);
    return 'connected';
  } catch (error) {
    // Client credential/configuration failures and ambiguous upstream
    // responses are retriable. Reconnect destroys the stored credential.
    const terminal = ['invalid_grant', 'invalid_scope', 'identity-mismatch', 'extra-identity',
      'extra-permission', 'missing-permission', 'scope-absent'];
    return error instanceof GrantFailure && terminal.includes(error.message) ? 'reconnect' : 'error';
  }
}

export function providerSpec(config) {
  const { provider, email, clientId, clientSecret } = config;
  requireValid(provider === 'gmail' || provider === 'outlook');
  requireValid(present(email) && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email));
  requireValid(present(clientId));
  let spec = providers[provider];
  if (config.personalDesktop === true) {
    requireValid(provider === 'outlook' && config.loopbackCallback === true && clientSecret === undefined);
    const authority = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
    spec = { ...spec, authorize: authority + 'authorize', token: authority + 'token' };
  } else {
    requireValid(config.personalDesktop === undefined && present(clientSecret));
  }
  return spec;
}

export function createFlow(config, send = fetch, now = Date.now, report = () => {}, onVerified) {
  const { provider, clientId } = config;
  const spec = providerSpec(config);
  const start = '/auth/' + provider;
  // Only two registered origins. Neither callback parameters nor forwarded
  // headers can set the redirect used in the provider requests.
  requireValid(config.loopbackCallback === undefined || typeof config.loopbackCallback === 'boolean');
  const callbackOrigin = config.loopbackCallback === true ? 'http://localhost:3000' : origin;
  const redirect = callbackOrigin + start + '/callback';
  const phases = [];
  async function step(label, run) {
    try {
      const value = await run();
      phases.push(label + '=pass');
      return value;
    } catch (error) {
      phases.push(label + '=fail' + (error instanceof GrantFailure ? ':' + error.message : ''));
      throw Error('Check failed');
    }
  }
  const expires = now() + 600_000;
  let session;
  let credentials = config;
  let result;
  return async function route({ url, headers, method, socket }) {
    if (!socket.authorized || socket.servername !== host || headers.host !== host) return [421];
    if (method !== 'GET') return [405];
    if (now() >= expires) return [403];
    if (url === '/healthz') return [200, {}, 'ready'];
    if (url === start && !session) {
      const source = headers['sec-fetch-site'];
      if (source && !['same-origin', 'none'].includes(source)) return [403];
      const state = opaque();
      const verifier = opaque();
      session = { state, verifier, browser: opaque() };
      const params = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: redirect,
        scope: spec.scopes.join(' '), state, code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        ...(provider === 'gmail'
          ? { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false' }
          : { prompt: 'select_account', response_mode: 'query' }),
      });
      return [303, {
        Location: spec.authorize + '?' + params,
        'Set-Cookie': cookie + '=' + session.browser + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600',
      }];
    }
    const cookies = (headers.cookie ?? '').split(/;\s*/).filter(pair => pair.startsWith(cookie + '='));
    if (!session || cookies.length !== 1 || cookies[0] !== cookie + '=' + session.browser) return [403];
    if (url === '/result' && result !== undefined) {
      const verified = result;
      result = undefined;
      report(phases.join(' '));
      return [verified ? 200 : 403, {
        'Set-Cookie': cookie + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      }, verified ? 'verified' : 'failed'];
    }
    if (!url.startsWith(start + '/callback?') || !session.state) return [403];
    const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    if (params.getAll('state').length !== 1 || params.get('state') !== session.state) return [403];
    // Consume before the first await, including provider refusals and timeouts.
    const verifier = session.verifier;
    session = { browser: session.browser };
    const input = credentials;
    credentials = undefined;
    try {
      await step('authorization', () => {
        requireValid(!params.has('error') && params.getAll('code').length === 1 && present(params.get('code')));
      });
      const saved = await verify(input, spec, redirect, params.get('code'), verifier, send, step);
      if (onVerified) await step('storage', () => onVerified(saved));
      result = true;
    } catch {
      result = false;
    }
    return [303, { Location: '/result' }];
  };
}
