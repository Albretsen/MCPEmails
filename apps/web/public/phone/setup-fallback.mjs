// This small module also runs on the standalone, session-free fallback page.
export const setupOrigin = 'https://mcp-emails-web-staging.vercel.app';
export const setupPaths = ['inbox', 'assistant', 'assistant/claude', 'assistant/chatgpt', 'assistant/muse']
  .map(path => '/continue-setup/' + path);

export function setupSchemeLink(platform, url) {
  if (platform !== 'ios' && platform !== 'android') return null;
  if (typeof url !== 'string') return null;
  const [base, fragment, extra] = url.split('#');
  if (extra !== undefined || !/^nonce=[0-9a-f]{32}&account=[0-9a-f]{64}$/.test(fragment)) return null;
  const path = setupPaths.find(path => base === setupOrigin + path);
  if (!path) return null;
  const scheme = platform === 'ios' ? 'com.mcpemails.staging' : 'mcpemails-dev';
  return scheme + '://setup/' + path.slice('/continue-setup/'.length) + '?' + fragment;
}

export function prepareFallback(win, platform) {
  const { document, history, location } = win;
  const link = setupSchemeLink(platform, location.href);
  history.replaceState(null, '', location.pathname);
  if (link) {
    document.querySelector('details a').href = link;
    document.querySelector('details').hidden = false;
  }
  // A tap opened this short-lived tab. Closing it preserves even unsaved
  // form state in the browser. A directly opened tab can still use the link.
  document.querySelector('main > a').addEventListener('click', event => {
    if (!link) return;
    event.preventDefault();
    // Embedded browsers may ignore target="_blank" and reuse the setup tab.
    if (history.length > 1) {
      history.back();
      return;
    }
    const fallback = event.currentTarget.href;
    win.close();
    win.setTimeout(() => location.replace(fallback), 300);
  });
}
