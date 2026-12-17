import { CHATGPT_DIRECTORY_LISTING_URL } from '@/lib/connect/chatgpt.mjs';
import { createHash } from 'node:crypto';
import { managedMobileReady, mobileOrigin } from '@/lib/mobile/deployment';
import { claudeInstallHref } from '@/lib/clients/install-links.mjs';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';

// Only the originating tab should carry the app launch across the vendor's
// setup pages. Never write an account, credential or shared browser cookie.
export function GET(request: Request) {
  if (!managedMobileReady() || new URL(request.url).origin !== mobileOrigin()) return new Response(null, { status: 404 });
  const server = mobileOrigin() + '/api/mcp';
  const destinations = {
    Claude: claudeInstallHref(server),
    claudeConnectors: 'https://claude.ai/settings/connectors',
    ChatGPT: customChatGPTSetup('chatgpt', server, 'en')?.href ?? CHATGPT_DIRECTORY_LISTING_URL,
  };
  const script = `
    const targets = ${JSON.stringify(destinations)};
    const [target, launch] = location.hash.slice(1).split('.');
    history.replaceState(null, '', location.pathname);
    if (Object.hasOwn(targets, target)) {
      try {
        sessionStorage.removeItem('mcpe.assistantLaunch');
        if (/^[A-Za-z0-9_-]{43}$/.test(launch)) {
          sessionStorage.setItem('mcpe.assistantLaunch', JSON.stringify({
            client: target === 'ChatGPT' ? 'chatgpt' : 'claude', launch
          }));
        }
      } catch {}
      location.replace(targets[target]);
    } else location.replace('/signup');
  `;
  const hash = createHash('sha256').update(script).digest('base64');
  return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCPEmails</title><script>' + script + '</script>', {
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; script-src 'sha256-" + hash + "'",
      'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
    },
  });
}
