// Server-to-server calls do not pass through the public MCP rewrite.
export function mailEdgeFetch(url: string, options: RequestInit) {
  if (process.env.MCP_EU_ROUTING !== '1') return fetch(url, options);
  const target = new URL(url);
  const expected = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (target.origin !== expected || !/^\/functions\/v1\/(mcp-server|client-api)\//.test(target.pathname)) {
    throw new Error('Unexpected mailbox endpoint');
  }
  const headers = new Headers(options.headers);
  headers.set('x-region', 'eu-central-1');
  return fetch(url, { ...options, headers, redirect: 'error' });
}
