import { setupOrigin } from '../../public/phone/setup-fallback.mjs';
export { setupSchemeLink } from '../../public/phone/setup-fallback.mjs';

// This is a navigation hint, never an authentication grant. The staging app
// independently checks its signed-in account and active workspace before use.
// The fresh salt keeps repeated handoffs from carrying a stable identifier.
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const assistants = new Set(['claude', 'chatgpt', 'muse']);

export async function setupLink(platform, { step, assistant, userId, workspaceId }) {
  if (!userId || !workspaceId || !globalThis.crypto?.subtle) return null;
  if (platform !== 'ios' && platform !== 'android') return null;
  if (step !== 'inbox' && step !== 'assistant') return null;
  if (assistant != null && (step !== 'assistant' || !supportsSetupAssistant(assistant))) return null;
  const path = assistant ? step + '/' + assistant : step;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const bytes = new TextEncoder().encode(['mcpemails', 'setup', 'v1', nonce, userId, workspaceId].join(':'));
  const account = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  return setupOrigin + '/continue-setup/' + path + '#nonce=' + nonce + '&account=' + account;
}

// Focus changes alone also happen for browser prompts. Only ask the parent to
// recheck server state after our launch actually backgrounded this page.
export function watchReturn(done) {
  let away = false;
  const hide = () => { away = true; };
  function show() {
    if (!away || document.hidden) return;
    stop();
    done();
  }
  const visibility = () => document.hidden ? hide() : show();
  const timeout = setTimeout(() => { if (!away) stop(); }, 60000);
  function stop() {
    clearTimeout(timeout);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  return stop;
}

export const supportsSetupAssistant = id => assistants.has(id);
