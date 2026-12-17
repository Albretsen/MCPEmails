import type { Assistant } from './model';
import { stagingServer } from './services.ts';

// Public instructions only. No account information or sign-in tokens are
// included when the user shares these instructions with their computer.
type Guide = { platform: string; intro: string; steps: string[]; command?: string };
const signIn = 'Sign in to MCPEmails and review which inboxes to share.';
const desktop = 'On your computer, follow these steps. Then return here.';
const project = 'In Terminal, open the project folder where you’ll use MCPEmails and run the command below.';
export const instructions: Record<Assistant, Guide> = {
  Claude: {
    platform: 'Web',
    intro: 'Open the prefilled connector or add it manually at claude.ai.',
    steps: [
      'At claude.ai, open Customize → Connectors → Add → Custom → Web.',
      'Enter MCPEmails and the server URL below. Select Continue.',
      'Review the settings, choose Sign in now and authorize MCPEmails.',
    ],
  },
  ChatGPT: {
    platform: 'Web only',
    intro: 'Use ChatGPT on the web. Custom servers require workspace permission.',
    steps: [
      'At chatgpt.com/plugins, choose + → Add custom MCP server.',
      'Name it MCPEmails. Under Connection, paste the URL below and choose OAuth.',
      'Review the warning and tools. Choose Create as a plugin, then sign in to MCPEmails.',
    ],
  },
  Cursor: {
    platform: 'Desktop',
    intro: 'This connects the local editor. Cloud agents have separate settings.',
    steps: [
      'On your computer, open ~/.cursor/mcp.json in Cursor. Create the file if needed.',
      'Use the configuration below. If mcpServers already exists, add only the mcpemails entry.',
      'Save, enable mcpemails in Cursor and sign in when prompted.',
    ],
    command: JSON.stringify({ mcpServers: { mcpemails: { url: stagingServer } } }, null, 2),
  },
  'VS Code': {
    platform: 'Desktop',
    intro: desktop,
    steps: [
      'In VS Code, press F1, run MCP: Add Server and select HTTP.',
      'Paste the server URL below and name it mcpemails. For personal use, save under Global → Copilot Global.',
      'Start the server. ' + signIn,
    ],
  },
  'Claude Code': {
    platform: 'Terminal',
    intro: 'Set this up on your computer for one project.',
    steps: [project, 'Start Claude Code in that folder. Type /mcp and choose mcpemails.', signIn],
    command: 'claude mcp add --transport http mcpemails ' + stagingServer,
  },
  Codex: {
    platform: 'Desktop',
    intro: 'On your computer, open Codex Settings → MCP servers.',
    steps: [
      'Select Add server, name it mcpemails and choose Streamable HTTP.',
      'Paste the server URL below, save and select Restart.',
      'Select Authenticate. ' + signIn,
    ],
  },
  'Gemini CLI': {
    platform: 'Terminal',
    intro: 'Set this up on your computer for one project.',
    steps: [project, 'Start Gemini CLI in that folder and run /mcp auth mcpemails.', signIn],
    command: 'gemini mcp add --transport http mcpemails ' + stagingServer,
  },
  Other: {
    platform: 'Remote MCP',
    intro: 'Check that your assistant supports remote MCP over HTTP and OAuth.',
    steps: [
      'Open your assistant’s settings and look for tools or connectors.',
      'Add a Streamable HTTP server named MCPEmails. Paste the URL below and choose OAuth if asked.',
      signIn,
    ],
  },
};

export const testPrompt = 'Which inboxes can you access through MCPEmails?';
export function desktopInstructions(name: Assistant) {
  const guide = instructions[name];
  return [
    'MCPEmails · Staging — ' + (name === 'Other' ? 'Remote MCP' : name),
    name === 'Claude' ? 'Open Claude on your computer.' : guide.intro,
    ...(name === 'ChatGPT' ? ['https://chatgpt.com/plugins'] : []),
    ...guide.steps.map((step, i) => String(i + 1) + '. ' + step),
    guide.command ?? stagingServer,
    ...(name === 'Codex' ? ['Alternatively, run these in Terminal:', 'codex mcp add mcpemails --url ' + stagingServer, 'codex mcp login mcpemails'] : []),
    'To check access, ask your assistant: “' + testPrompt + '”',
  ].join('\n\n');
}
