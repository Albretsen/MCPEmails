import { locale, t } from '../i18n/index.ts';
import { production } from '../auth/deployment.ts';
import { clientIds, type Assistant } from './model.ts';
import { chatGPT, commands, desktopLink, stagingServer } from './assistantLinks.ts';
import { usesApiKey } from '../../../web/src/lib/onboarding/connect-steps.mjs';

import { inboxCountCommand, clineCommand, mobileConfig, desktopSteps, createKey, header, keyAdvice, museSetupPrompt } from '../../../web/src/lib/onboarding/mobile-guides.mjs';

export { clientIds };

export function initializedClient(assistant: Assistant, initialized?: readonly string[]) {
  return assistant !== 'Other' && !!initialized?.includes(clientIds[assistant]);
}

export function matchesActivity(assistant: Assistant, result: { client: string; connectedAt: string } | undefined,
  openedAt: number, now: number) {
  if (!result || assistant === 'Other' || result.client !== clientIds[assistant]) return false;
  const at = Date.parse(result.connectedAt);
  return at >= openedAt && at <= now;
}

export const displayName = (name: Assistant) => name === 'Other' ? t('Other MCP assistant') : name;
type Guide = { platform: string; intro: string; steps: string[]; command?: string };
const signIn = t('Sign in to MCPEmails and choose which inboxes to share.');
const project = t('Open your project folder in Terminal and run the command below.');
export const musePrompt = locale === 'en' ? museSetupPrompt(stagingServer) : t('Create a custom MCPEmails connector for {server} using Streamable HTTP and OAuth with PKCE S256. Use dynamic registration at {register} and the token endpoint {token}. Request read:email only. If supported, show me how to sign in securely. Otherwise stop. Do not read mail or request passwords or keys in chat.', {
  server: stagingServer, register: new URL('/api/oauth/register', stagingServer).href,
  token: new URL('/api/oauth/token', stagingServer).href,
});
export const chatGPTExisting = t('In ChatGPT, look under Plugins → Installed for {plugin}. For another account, look under … for Change connection. Choose Connect if prompted. Several accounts may stay linked. If ChatGPT says this account is already connected, cancel and test it in a new chat. Check the account and inboxes before approving.', { plugin: production ? 'Any Mailbox' : 'MCPEmails STAGING' });

export const instructions: Record<Assistant, Guide> = {
  Claude: {
    platform: 'App or web',
    intro: t('Check the server address in Claude before you connect.'),
    steps: [
      t('In Claude, look for MCPEmails in Plugins or Connectors. If it’s listed, check the server address and choose Connect if available.'),
      t('For a new custom web connector, enter the server URL below and check the name. Choose OAuth if asked. If Claude says the URL already exists, cancel and search for MCPEmails.'),
      t('If a banner hides Continue, dismiss the banner and scroll down.'),
      t('Review access in MCPEmails. Choose your inboxes and approve only the permissions you need.'),
      t('Return to Claude and try MCPEmails in a new chat.'),
    ],
  },
  ChatGPT: {
    platform: 'App or web',
    intro: production ? t('Connect Any Mailbox by MCPEmails in ChatGPT.') : t('Look for MCPEmails STAGING in ChatGPT. Creating a new plugin requires web access and workspace permission.'),
    steps: production ? chatGPT.steps : [
      t('Use ChatGPT web on a computer. Links on your phone may open the app instead.'),
      ...chatGPT.steps,
      t('If + is missing, check your plan or ask your workspace admin for access.'),
    ],
  },
  Cursor: {
    platform: 'Desktop',
    intro: t('Send the install link to your computer to open it in Cursor.'),
    steps: [
      t(desktopSteps.cursor),
      t('For manual setup, merge the configuration below into ~/.cursor/mcp.json.'),
      t('Enable mcpemails in Cursor.') + ' ' + signIn,
    ],
    command: JSON.stringify({ mcpServers: { mcpemails: { url: stagingServer } } }, null, 2),
  },
  'VS Code': {
    platform: 'Desktop',
    intro: t('Send the install link to your computer to add MCPEmails in VS Code.'),
    steps: [
      t('Open the shared link on your computer or run MCP: Add Server in VS Code.'),
      t('For manual setup, choose HTTP, enter the URL below and name the server mcpemails.'),
      t('Start the server.') + ' ' + signIn,
    ],
  },
  'Claude Code': {
    platform: 'Terminal',
    intro: t('Add MCPEmails to a project on your computer.'),
    steps: [project, t('Run {cmd} in that folder. For a terminal without a browser, use {alt}.', { cmd: 'claude mcp login mcpemails', alt: 'claude mcp login --no-browser mcpemails' }), signIn],
    command: commands['Claude Code'],
  },
  Codex: {
    platform: 'Desktop',
    intro: t('Add MCPEmails in Codex settings or use the terminal command on your computer.'),
    steps: [
      t('In Codex settings, look for MCP servers or use the terminal commands below.'),
      t('For manual setup, add mcpemails with Streamable HTTP and the server URL. Save the server.'),
      t('If prompted, select Authenticate.') + ' ' + signIn,
    ],
  },
  'Gemini CLI': {
    platform: 'Terminal',
    intro: t('Add MCPEmails to a project on your computer.'),
    steps: [t('Use a trusted project folder. Sign in to Gemini CLI in that folder, then run the command below in Terminal.'), t('Inside Gemini CLI, run /mcp auth mcpemails.'), signIn],
    command: commands['Gemini CLI'],
  },
  Muse: {
    platform: 'Chat',
    intro: t('Copy the setup prompt into a new Muse chat. If the web link asks you to sign in, open Muse yourself and start a side chat.'),
    steps: [t('Paste the setup prompt into Muse.'), t('If supported, check the sign-in address before continuing. Never send a key or password in chat.'), signIn,
      t('If Muse repeats a request, review the details. Always allow can cover the domain and all subdomains. You can stop instead.')],
    command: musePrompt,
  },
  Windsurf: {
    platform: 'Desktop',
    intro: t('For Devin Local in Devin Desktop. Legacy Cascade uses a different format.'),
    steps: [t(desktopSteps.windsurf), t('Save the file. When asked, authorize MCPEmails.'), signIn],
    command: commands.Windsurf,
  },
  Zed: {
    platform: 'Desktop',
    intro: t('Add an MCP server to the Agent Panel in Zed.'),
    steps: [t('Open settings.json in Zed.'), t('Merge the configuration below with your settings and save.'), signIn],
    command: commands.Zed,
  },
  Raycast: {
    platform: 'Desktop',
    intro: t('Use the Install MCP Server command in Raycast.'),
    steps: [t(desktopSteps.raycast), signIn],
  },
  Warp: {
    platform: 'Desktop',
    intro: t('Connect MCPEmails in Warp’s agent settings.'),
    steps: [t(desktopSteps.warp), signIn],
  },
  Cline: {
    platform: 'Terminal',
    intro: t('Use a remote server in Cline. Check authentication options before creating a key.'),
    steps: [t(desktopSteps.cline), t(keyAdvice), t('For key access only:') + ' ' + t(createKey), t(header)],
    command: clineCommand(stagingServer),
  },
  JetBrains: {
    platform: 'Desktop',
    intro: t('Check whether AI Assistant supports OAuth or private request headers.'),
    steps: [t(desktopSteps.jetbrains), t(keyAdvice), t('For key access only:') + ' ' + t(createKey), t(header)],
    command: mobileConfig('jetbrains', stagingServer)!.text,
  },
  'API / curl': {
    platform: 'Terminal',
    intro: t('Use a scoped API key to connect your own MCP client.'),
    steps: [t(desktopSteps.curl), t('Use API keys on your signed-in computer. Revoke the test key when finished.')],
    command: inboxCountCommand(stagingServer),
  },
  Other: {
    platform: 'Remote MCP',
    intro: t('Use an assistant that supports Streamable HTTP and OAuth.'),
    steps: [t(desktopSteps.other)],
  },
};

export const testPrompt = t('Use the existing MCPEmails connection. Count the inboxes you can access. Return only the number. Do not read any messages.');
export function desktopInstructions(name: Assistant, installed = false) {
  const guide = instructions[name];
  const link = desktopLink(name);
  if (name === 'ChatGPT' && installed) {
    return [chatGPTExisting, link, t('Check access in a new chat') + '. “' + testPrompt + '”'].join('\n\n');
  }
  return [
    (production ? 'MCPEmails · ' : 'MCPEmails · Staging · ') + displayName(name),
    ...(link ? [link] : []),
    ...guide.steps.map((step, i) => String(i + 1) + '. ' + step),
    ...(production && name === 'ChatGPT' ? [] : [guide.command ?? stagingServer]),
    ...(name === 'Codex' ? [commands.Codex, 'codex mcp login mcpemails'] : []),
    ...(usesApiKey(clientIds[name]) ? [t('On your signed-in computer:') + ' ' + new URL('/dashboard/keys', stagingServer).href, t('Keep your API key on your computer. Never send it in a message.')] : []),
    ...(name === 'API / curl' ? [] : [t('To check access, ask your assistant “{prompt}”', { prompt: testPrompt })]),
  ].join('\n\n');
}
