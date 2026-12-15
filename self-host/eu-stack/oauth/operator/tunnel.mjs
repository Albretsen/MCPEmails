// Loopback-only HTTP CONNECT. No TLS termination, header echo or URL logs.
// Playwright's ephemeral browser context holds the origin-scoped certificate.
import http from 'node:http';
import net from 'node:net';

export const hostname = 'eu-staging.mcpemails.com';
const hosts = {
  gmail: ['accounts.google.com', 'accounts.youtube.com', 'www.gstatic.com',
    'ssl.gstatic.com', 'accounts.gstatic.com', 'fonts.gstatic.com',
    'fonts.googleapis.com', 'lh3.googleusercontent.com', 'www.google.com'],
  outlook: ['login.microsoftonline.com', 'login.microsoft.com', 'login.live.com',
    'account.live.com', 'account.microsoft.com', 'logincdn.msauth.net',
    'aadcdn.msauth.net', 'aadcdn.msftauth.net', 'aadcdn.msftauthimages.net',
    'aadcdn.msauthimages.net', 'login.microsoftonline-p.com', 'logincdn.msftauth.net',
    'res.cdn.office.net', 'logincdn.msauthimages.net', 'logincdn.msftauthimages.net'],
};

export function destination(provider, target, port) {
  if (!Object.hasOwn(hosts, provider)) return null;
  if (target === hostname + ':443') return { host: '127.0.0.1', port };
  const host = hosts[provider].find(name => target === name + ':443');
  return host ? { host, port: 443 } : null;
}

export async function tunnel(provider, port) {
  const sockets = new Set();
  function track(socket) {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  }
  const proxy = http.createServer((_req, res) => res.writeHead(403).end());
  proxy.on('connection', track);
  proxy.on('connect', (req, client, head) => {
    const target = destination(provider, req.url, port);
    if (!target) return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const upstream = track(net.connect(target));
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    upstream.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
  });
  await new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + proxy.address().port,
    close() {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    },
  };
}
