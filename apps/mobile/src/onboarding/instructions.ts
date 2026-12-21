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

export const displayName = (name: Assistant) => name === 'Other' ? 'Other MCP assistant' : name;
type Guide = { platform: string; intro: string; steps: string[]; command?: string };
const signIn = 'Sign in to MCPEmails and choose which inboxes to share.';
const project = 'Open your project folder in Terminal and run the command below.';
export const musePrompt = museSetupPrompt(stagingServer);
export const chatGPTExisting = 'In ChatGPT, look under Plugins → Installed for ' + (production ? 'Any Mailbox' : 'MCPEmails STAGING') +
  '. For another account, look under … for Change connection. Choose Connect if prompted. Several accounts may stay linked. If ChatGPT says this account is already connected, cancel and test it in a new chat. Check the account and inboxes before approving.';

export const instructions: Record<Assistant, Guide> = {
  Claude: {
    platform: 'App or web',
    intro: 'Check the server address in Claude before you connect.',
    steps: [
      'In Claude, look for MCPEmails in Plugins or Connectors. If it’s listed, check the server address and choose Connect if available.',
      'For a new custom web connector, enter the server URL below and check the name. Choose OAuth if asked. If Claude says the URL already exists, cancel and search for MCPEmails.',
      'If a banner hides Continue, dismiss the banner and scroll down.',
      'Review access in MCPEmails. Choose your inboxes and approve only the permissions you need.',
      'Return to Claude and try MCPEmails in a new chat.',
    ],
  },
  ChatGPT: {
    platform: 'App or web',
    intro: production ? 'Connect Any Mailbox by MCPEmails in ChatGPT.' : 'Look for MCPEmails STAGING in ChatGPT. Creating a new plugin requires web access and workspace permission.',
    steps: production ? chatGPT.steps : [
      'Use ChatGPT web on a computer. Links on your phone may open the app instead.',
      ...chatGPT.steps,
      'If + is missing, check your plan or ask your workspace admin for access.',
    ],
  },
  Cursor: {
    platform: 'Desktop',
    intro: 'Send the install link to your computer to open it in Cursor.',
    steps: [
      desktopSteps.cursor,
      'For manual setup, merge the configuration below into ~/.cursor/mcp.json.',
      'Enable mcpemails in Cursor. ' + signIn,
    ],
    command: JSON.stringify({ mcpServers: { mcpemails: { url: stagingServer } } }, null, 2),
  },
  'VS Code': {
    platform: 'Desktop',
    intro: 'Send the install link to your computer to add MCPEmails in VS Code.',
    steps: [
      'Open the shared link on your computer or run MCP: Add Server in VS Code.',
      'For manual setup, choose HTTP, enter the URL below and name the server mcpemails.',
      'Start the server. ' + signIn,
    ],
  },
  'Claude Code': {
    platform: 'Terminal',
    intro: 'Add MCPEmails to a project on your computer.',
    steps: [project, 'Run claude mcp login mcpemails in that folder. For a terminal without a browser, use claude mcp login --no-browser mcpemails.', signIn],
    command: commands['Claude Code'],
  },
  Codex: {
    platform: 'Desktop',
    intro: 'Add MCPEmails in Codex settings or use the terminal command on your computer.',
    steps: [
      'In Codex settings, look for MCP servers or use the terminal commands below.',
      'For manual setup, add mcpemails with Streamable HTTP and the server URL. Save the server.',
      'If prompted, select Authenticate. ' + signIn,
    ],
  },
  'Gemini CLI': {
    platform: 'Terminal',
    intro: 'Add MCPEmails to a project on your computer.',
    steps: ['Use a trusted project folder. Sign in to Gemini CLI in that folder, then run the command below in Terminal.', 'Inside Gemini CLI, run /mcp auth mcpemails.', signIn],
    command: commands['Gemini CLI'],
  },
  Muse: {
    platform: 'Chat',
    intro: 'Copy the setup prompt into a new Muse chat. If the web link asks you to sign in, open Muse yourself and start a side chat.',
    steps: ['Paste the setup prompt into Muse.', 'If supported, check the sign-in address before continuing. Never send a key or password in chat.', signIn,
      'If Muse repeats a request, review the details. Always allow can cover the domain and all subdomains. You can stop instead.'],
    command: musePrompt,
  },
  Windsurf: {
    platform: 'Desktop',
    intro: 'For Devin Local in Devin Desktop. Legacy Cascade uses a different format.',
    steps: [desktopSteps.windsurf, 'Save the file. When asked, authorize MCPEmails.', signIn],
    command: commands.Windsurf,
  },
  Zed: {
    platform: 'Desktop',
    intro: 'Add an MCP server to the Agent Panel in Zed.',
    steps: ['Open settings.json in Zed.', 'Merge the configuration below with your settings and save.', signIn],
    command: commands.Zed,
  },
  Raycast: {
    platform: 'Desktop',
    intro: 'Use the Install MCP Server command in Raycast.',
    steps: [desktopSteps.raycast, signIn],
  },
  Warp: {
    platform: 'Desktop',
    intro: 'Connect MCPEmails in Warp’s agent settings.',
    steps: [desktopSteps.warp, signIn],
  },
  Cline: {
    platform: 'Terminal',
    intro: 'Use a remote server in Cline. Check authentication options before creating a key.',
    steps: [desktopSteps.cline, keyAdvice, 'For key access only: ' + createKey, header],
    command: clineCommand(stagingServer),
  },
  JetBrains: {
    platform: 'Desktop',
    intro: 'Check whether AI Assistant supports OAuth or private request headers.',
    steps: [desktopSteps.jetbrains, keyAdvice, 'For key access only: ' + createKey, header],
    command: mobileConfig('jetbrains', stagingServer)!.text,
  },
  'API / curl': {
    platform: 'Terminal',
    intro: 'Use a scoped API key to connect your own MCP client.',
    steps: [desktopSteps.curl, 'Use API keys on your signed-in computer. Revoke the test key when finished.'],
    command: inboxCountCommand(stagingServer),
  },
  Other: {
    platform: 'Remote MCP',
    intro: 'Use an assistant that supports Streamable HTTP and OAuth.',
    steps: [desktopSteps.other],
  },
};

export const testPrompt = 'Use the existing MCPEmails connection. Count the inboxes you can access. Return only the number. Do not read any messages.';
export function desktopInstructions(name: Assistant, installed = false) {
  const guide = instructions[name];
  const link = desktopLink(name);
  if (name === 'ChatGPT' && installed) {
    return [chatGPTExisting, link, 'Check access in a new chat. “' + testPrompt + '”'].join('\n\n');
  }
  return [
    (production ? 'MCPEmails · ' : 'MCPEmails · Staging · ') + displayName(name),
    ...(link ? [link] : []),
    ...guide.steps.map((step, i) => String(i + 1) + '. ' + step),
    ...(production && name === 'ChatGPT' ? [] : [guide.command ?? stagingServer]),
    ...(name === 'Codex' ? [commands.Codex, 'codex mcp login mcpemails'] : []),
    ...(usesApiKey(clientIds[name]) ? ['On your signed-in computer: ' + new URL('/dashboard/keys', stagingServer).href, 'Keep your API key on your computer. Never send it in a message.'] : []),
    ...(name === 'API / curl' ? [] : ['To check access, ask your assistant “' + testPrompt + '”']),
  ].join('\n\n');
}
