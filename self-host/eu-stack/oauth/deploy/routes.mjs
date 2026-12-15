// Keep the two surfaces separate. Callback codes only reach the operator's
// loopback mTLS listener. The dashboard can see and act on fixed accounts.
const hostname = 'eu-staging.mcpemails.com';
const denied = [403, {}, 'Denied'];

export function grantRoutes(store, now = Date.now) {
  // The operator uses one local redirect port, hence one pending flow.
  let current;
  let expiry;
  function forget() {
    clearTimeout(expiry);
    current = undefined;
  }
  return async (req) => {
    if (!req.socket.authorized || req.socket.servername !== hostname ||
      req.method !== 'GET' || req.headers.host !== hostname) return denied;
    if (req.url === '/healthz') return [200, {}, 'ready'];
    const start = /^\/auth\/(gmail|outlook)$/.exec(req.url);
    if (start) {
      if (!store.list().some(row => row.provider === start[1])) return denied;
      forget();
      current = { route: store.createFlow(start[1]), expires: now() + 600_000 };
      // Drop the PKCE verifier and browser binding even when no one returns.
      expiry = setTimeout(forget, 600_000);
      expiry.unref();
    }
    const pending = current;
    if (!pending || now() >= pending.expires) return denied;
    const result = await pending.route(req);
    if (current === pending && req.url === '/result' && result[2]) forget();
    return result;
  };
}

export function dashboardRoutes(store, { dashboard, navScript }) {
  const json = data => [200, { 'Content-Type': 'application/json' }, JSON.stringify(data)];
  const summary = ({ provider, email, status, verifiedAt }) => ({ provider, email, status, verifiedAt });
  return async ({ method, url, headers }) => {
    if (headers.host !== hostname || headers.cookie || headers.authorization) return denied;
    if (method === 'GET' && url === '/eu-provider-link.js') {
      return [200, { 'Content-Type': 'application/javascript; charset=utf-8' }, navScript()];
    }
    // The only peer is the mTLS gateway via an owner-only Unix socket.
    // It injects this header after its application-session subrequest.
    if (headers['x-eu-authenticated'] !== '1') return denied;
    if (method === 'GET' && url === '/dashboard/providers') {
      return [200, { 'Content-Type': 'text/html; charset=utf-8' }, dashboard()];
    }
    if (method === 'GET' && url === '/api/eu/accounts') return json(store.list().map(summary));
    const op = /^\/api\/eu\/(gmail|outlook)\/(refresh|disconnect)$/.exec(url);
    if (method !== 'POST' || !op || headers.origin !== 'https://' + hostname ||
      headers['x-eu-action'] !== '1' || !store.list().some(row => row.provider === op[1])) return denied;
    return json(summary(await store[op[2]](op[1])));
  };
}
