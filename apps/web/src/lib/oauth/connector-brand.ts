import { vendorForWebRedirect, vendorLabel } from './client-identity.ts';
import { verifiedCallback } from './verified-callbacks.ts';
import { identifyStepUpLimitedClient } from './consent-presets.ts';
import { chipClientFromUrl, chipClientLabel } from '../onboarding/clients.mjs';

// Display only. Never infer a brand from a registrant's name or logo URL.
// Keep the analytics chip vocabulary independent of this larger display list.
export function connectorBrand(clientId: string, redirectUri: string) {
  const pinned = verifiedCallback(redirectUri);
  if (pinned) {
    if (pinned.shared) return null;
    const logo = pinned.label === 'Perplexity' ? 'perplexity' : pinned.label === 'Muse' ? 'muse' : null;
    return { app: pinned.label, logo };
  }
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === 'claude:') return { app: 'Claude Desktop', logo: 'claude' };
  if (['cursor:', 'vscode:', 'vscode-insiders:'].includes(url.protocol)) {
    const logo = url.protocol === 'cursor:' ? 'cursor' : 'vscode';
    return { app: chipClientLabel(logo), logo };
  }
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (loopback) {
    if (clientId === 'claude-desktop') return { app: 'Claude Desktop', logo: 'claude' };
    if (clientId === 'cursor-v1') return { app: 'Cursor', logo: 'cursor' };
    if (clientId === 'https://claude.ai/oauth/claude-code-client-metadata') return { app: 'Claude Code', logo: 'claude_code' };
    if (identifyStepUpLimitedClient({ clientId, redirectUri }) === 'codex') return { app: 'Codex', logo: 'chatgpt' };
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const vendor = vendorForWebRedirect(redirectUri);
  if (vendor === 'google') return { app: 'Google', logo: 'google' };
  if (vendor === 'xai') return { app: 'Grok', logo: 'grok' };
  if (vendor === 'mistral') return { app: 'Mistral AI', logo: 'mistral' };
  if (vendor === 'meta') return { app: 'Muse', logo: 'muse' };
  if (vendor === 'vscode') return { app: 'VS Code', logo: 'vscode' };
  if (vendor === 'anthropic' && clientId === 'claude-code') return { app: 'Claude Code', logo: 'claude_code' };
  if (vendor === 'openai' && identifyStepUpLimitedClient({ clientId, redirectUri }) === 'codex') return { app: 'Codex', logo: 'chatgpt' };
  if (url.hostname === 'gemini.google.com') return { app: 'Gemini', logo: 'gemini' };
  const logo = chipClientFromUrl(redirectUri);
  if (logo && logo !== 'muse') return { app: chipClientLabel(logo), logo };
  const app = vendorLabel(vendor);
  return app && vendor !== 'mcpemails' ? { app, logo: null } : null;
}

export function connectorEntry(redirect: string | null) {
  if (!redirect?.startsWith('/authorize?')) return null;
  const params = new URLSearchParams(redirect.slice('/authorize?'.length));
  return connectorBrand(params.get('client_id') ?? '', params.get('redirect_uri') ?? '') ?? { app: null, logo: null };
}
