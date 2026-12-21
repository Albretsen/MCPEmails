import { locale, t } from '../i18n/index.ts';
import { webOrigin } from '../auth/deployment.ts';
// The dashboard and native setup use the same vendor link and command builders.
// Never accept the web default origin in a staging app.
import { claudeInstallHref, cursorWebInstallHref, vscodeWebInstallHref, INSTALL_COMMANDS } from '../../../web/src/lib/clients/install-links.mjs';
import { customChatGPTSetup } from '../../../web/src/lib/clients/custom-setup.mjs';
import { mobileConfig } from '../../../web/src/lib/onboarding/mobile-guides.mjs';
import { openClientHref } from '../../../web/src/lib/onboarding/connect-steps.mjs';
import { fromByteArray } from 'base64-js';

export const origin = webOrigin;
export const stagingServer = origin + '/api/mcp';
// The web listing module imports locale JSON dynamically, which Metro cannot
// resolve. A parity test ties this URL to the directory listing on the web.
export const chatGPT = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'production-release' ? {
  href: 'https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e',
  steps: [
    t('In ChatGPT, open Any Mailbox by MCPEmails. Install it if prompted.'),
    t('If Connect is offered, choose it and sign in to MCPEmails.'),
    t('Review access and choose which mailboxes to share.'),
  ],
} : customChatGPTSetup('chatgpt', stagingServer, locale)!;
export const assistantLinks = {
  Claude: claudeInstallHref(stagingServer),
  ChatGPT: chatGPT.href,
  Muse: openClientHref('muse')!,
};
export const commands = {
  Codex: INSTALL_COMMANDS.codex(stagingServer),
  'Claude Code': INSTALL_COMMANDS['claude-code'](stagingServer),
  'Gemini CLI': INSTALL_COMMANDS['gemini-cli'](stagingServer),
  Windsurf: mobileConfig('windsurf', stagingServer)!.text,
  Zed: mobileConfig('zed', stagingServer)!.text,
};
export function desktopLink(assistant: string) {
  if (assistant === 'Cursor') return cursorWebInstallHref(stagingServer,
    (value: string) => fromByteArray(new TextEncoder().encode(value)));
  if (assistant === 'VS Code') return vscodeWebInstallHref(stagingServer);
  if (assistant === 'Claude' || assistant === 'ChatGPT' || assistant === 'Muse') return assistantLinks[assistant];
}
