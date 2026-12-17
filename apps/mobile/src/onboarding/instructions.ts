import type { Assistant } from './model';
import { chatGPT, commands, desktopLink, stagingServer } from './assistantLinks.ts';
import { usesApiKey } from '../../../web/src/lib/onboarding/connect-steps.mjs';

// The IDs also identify clients in web onboarding and verified tool activity.
export const clientIds = {
  Claude: 'claude', ChatGPT: 'chatgpt', Cursor: 'cursor', 'VS Code': 'vscode',
  'Claude Code': 'claude_code', Codex: 'codex', 'Gemini CLI': 'gemini', Muse: 'muse',
  Windsurf: 'windsurf', Zed: 'zed', Raycast: 'raycast', Warp: 'warp', Cline: 'cline',
  JetBrains: 'jetbrains', 'API / curl': 'curl', Other: 'other',
} as const satisfies Record<Assistant, string>;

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
const createKey = 'On your computer, open API keys in MCPEmails and create a key with just the permissions you need.';
const header = 'Set the Authorization header to “Bearer” followed by a space and your key. Keep the key private.';
export const musePrompt = 'Create an MCPEmails connector for ' + stagingServer +
  ' using Streamable HTTP and OAuth. Show me the sign-in link, then list my inboxes without opening any mail.';

export const instructions: Record<Assistant, Guide> = {
  Claude: {
    platform: 'App or web',
    intro: 'Claude opens with the server details filled in.',
    steps: [
      'In Claude, open Customize → Connectors → Add → Custom → Web.',
      'Enter MCPEmails and the server URL below. Choose Continue.',
      'Choose Sign in now, then Add. If MCPEmails is already listed, open it and tap Connect.',
      'Review access in MCPEmails. Choose your inboxes and approve only the permissions you need.',
      'Return to Claude and try MCPEmails in a new chat.',
    ],
  },
  ChatGPT: {
    platform: 'Web',
    intro: 'Add MCPEmails as a custom plugin on ChatGPT’s website. You may need workspace permission.',
    steps: chatGPT.steps,
  },
  Cursor: {
    platform: 'Desktop',
    intro: 'Send the install link to your computer to open it in Cursor.',
    steps: [
      'Open the shared link on your computer, then choose Install in Cursor.',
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
    steps: [project, 'Start Claude Code in that folder. Type /mcp and choose mcpemails.', signIn],
    command: commands['Claude Code'],
  },
  Codex: {
    platform: 'Desktop',
    intro: 'Add MCPEmails in Codex settings or use the terminal command on your computer.',
    steps: [
      'In Codex, open Settings → MCP servers → Add server.',
      'Name it mcpemails, choose Streamable HTTP, paste the URL, save and restart.',
      'Select Authenticate. ' + signIn,
    ],
  },
  'Gemini CLI': {
    platform: 'Terminal',
    intro: 'Add MCPEmails to a project on your computer.',
    steps: [project, 'Start Gemini CLI in that folder and run /mcp auth mcpemails.', signIn],
    command: commands['Gemini CLI'],
  },
  Muse: {
    platform: 'Chat',
    intro: 'Ask Muse to create a connector with the setup prompt below.',
    steps: ['Paste the setup prompt into Muse.', 'Open the sign-in link that Muse provides.', signIn],
    command: musePrompt,
  },
  Windsurf: {
    platform: 'Desktop',
    intro: 'Add MCPEmails to the MCP configuration in Cascade.',
    steps: ['In Cascade, open the menu and choose Open MCP config file.',
      'Merge the server below into mcpServers and save.', signIn],
    command: commands.Windsurf,
  },
  Zed: {
    platform: 'Desktop',
    intro: 'Add an MCP server to the Agent Panel in Zed.',
    steps: ['Open settings.json in Zed.', 'Merge the entry below into context_servers and save.', signIn],
    command: commands.Zed,
  },
  Raycast: {
    platform: 'Desktop',
    intro: 'Use the Install MCP Server command in Raycast.',
    steps: ['Run Install MCP Server in Raycast.', 'Name it MCPEmails, choose HTTP and enter the server URL.',
      'Choose Install MCP Server, then Sign In. ' + signIn],
  },
  Warp: {
    platform: 'Desktop',
    intro: 'Connect MCPEmails in Warp’s agent settings.',
    steps: ['Open Settings → Agents → MCP servers → Add.', 'Choose Streamable HTTP, paste the URL and confirm.', signIn],
  },
  Cline: {
    platform: 'Desktop',
    intro: 'Add a remote server in Cline with an API key you create on your computer.',
    steps: [createKey, 'In Cline, open MCP Servers → Remote Servers. Add MCPEmails with the URL and Streamable HTTP.', header],
  },
  JetBrains: {
    platform: 'Desktop',
    intro: 'Give AI Assistant access with a scoped API key on your computer.',
    steps: [createKey, 'Open Settings → Tools → AI Assistant → Model Context Protocol. Add a Streamable HTTP server with the URL.', header],
  },
  'API / curl': {
    platform: 'Terminal',
    intro: 'Use a scoped API key to connect your own MCP client.',
    steps: [createKey, 'Configure your client for Streamable HTTP at the address below.', header],
  },
  Other: {
    platform: 'Remote MCP',
    intro: 'Use an assistant that supports Streamable HTTP and OAuth.',
    steps: ['Open your assistant’s connector settings.', 'Add MCPEmails with the URL below. Select Streamable HTTP and OAuth.', signIn],
  },
};

export const testPrompt = 'Which inboxes can you access through MCPEmails?';
export function desktopInstructions(name: Assistant) {
  const guide = instructions[name];
  const link = desktopLink(name);
  return [
    'MCPEmails · Staging — ' + displayName(name),
    ...(link ? [link] : []),
    ...guide.steps.map((step, i) => String(i + 1) + '. ' + step),
    guide.command ?? stagingServer,
    ...(name === 'Codex' ? [commands.Codex, 'codex mcp login mcpemails'] : []),
    ...(usesApiKey(clientIds[name]) ? ['Keep your API key on your computer. Never send it in a message.'] : []),
    'To check access, ask your assistant “' + testPrompt + '”',
  ].join('\n\n');
}
