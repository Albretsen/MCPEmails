// The dashboard and native setup use the same vendor link and command builders.
// Never accept the web default origin in a staging app.
import { claudeInstallHref, cursorWebInstallHref, vscodeWebInstallHref, INSTALL_COMMANDS } from '../../../web/src/lib/clients/install-links.mjs';
import { customChatGPTSetup } from '../../../web/src/lib/clients/custom-setup.mjs';
import { configSnippet, openClientHref } from '../../../web/src/lib/onboarding/connect-steps.mjs';
import { fromByteArray } from 'base64-js';

export const origin = 'https://staging.mcpemails.com';
export const stagingServer = origin + '/api/mcp';
export const chatGPT = customChatGPTSetup('chatgpt', stagingServer, 'en')!;
export const assistantLinks = {
  Claude: claudeInstallHref(stagingServer),
  ChatGPT: chatGPT.href,
  Muse: openClientHref('muse')!,
};
export const commands = {
  Codex: INSTALL_COMMANDS.codex(stagingServer),
  'Claude Code': INSTALL_COMMANDS['claude-code'](stagingServer),
  'Gemini CLI': INSTALL_COMMANDS['gemini-cli'](stagingServer),
  Windsurf: configSnippet('windsurf', stagingServer)!.text,
  Zed: configSnippet('zed', stagingServer)!.text,
};
export function desktopLink(assistant: string) {
  if (assistant === 'Cursor') return cursorWebInstallHref(stagingServer,
    (value: string) => fromByteArray(new TextEncoder().encode(value)));
  if (assistant === 'VS Code') return vscodeWebInstallHref(stagingServer);
  if (assistant === 'Claude' || assistant === 'ChatGPT' || assistant === 'Muse') return assistantLinks[assistant];
}
