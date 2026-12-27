// These instructions travel in plain-text shares as well as the phone UI.
// Only public server addresses and commands belong here. Never include grants.
export function mobileConfig(client, url) {
  if (client === 'jetbrains') {
    return { file: 'AI Assistant', text: JSON.stringify({ mcpServers: { mcpemails: { url } } }, null, 2) };
  }
  if (client === 'windsurf') {
    // https://docs.devin.ai/cli/extensibility/mcp/configuration
    return { file: '~/.config/devin/mcp_config.json', text: JSON.stringify({ mcpServers: { mcpemails: { url } } }, null, 2) };
  }
  if (client === 'zed') {
    return { file: 'settings.json', text: JSON.stringify({ context_servers: { mcpemails: { url } } }, null, 2) };
  }
  return null;
}

// https://www.meta.com/help/superintelligence/1687253048996149/
// Meta documents custom requests in chat. Protocol support can vary.
export function museSetupPrompt(server) {
  const origin = new URL(server).origin;
  return 'Create a custom MCPEmails connector for ' + server +
    ' using Streamable HTTP and OAuth with PKCE S256. Use dynamic registration at ' + origin +
    '/api/oauth/register and the token endpoint ' + origin +
    '/api/oauth/token. Request read:email only. If supported, show me how to sign in securely. Otherwise stop. Do not read mail or request passwords or keys in chat.';
}

// Keep credentials out of the copied text, command history and curl argv.
// A subshell discards the local key. Filter the response before printing it.
export function inboxCountCommand(url) {
  if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/api\/mcp$/.test(url)) throw new Error('Invalid server URL');
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'inbox_list', arguments: {} } });
  return [
    '(',
    '  set +x',
    '  set -o pipefail',
    '  read -rs -p "MCPEmails API key: " key || exit 1',
    '  echo',
    '  printf \'Authorization: %s %s\\n\' "Bearer" "$key" |',
    '  curl -qfsS -H @- -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d \'' + body + '\' ' + url + ' |',
    '  jq -e \'.result.structuredContent.inboxes | select(type == "array") | length\'',
    ')',
  ].join('\n');
}

// A client that is not here shows its install action's own text (setup-action.mjs).
export const desktopSteps = {
  cursor: 'Open the shared link on your computer. Sign in to Cursor if prompted. If the installer opens, review the server before installing.',
  gemini_cli: 'Use a trusted project folder. Sign in to Gemini CLI in that folder before adding the server. After adding it, run /mcp auth mcpemails inside Gemini CLI.',
  windsurf: 'For Windsurf users on Devin Desktop with Devin Local 3.6 or later, merge this configuration into ~/.config/devin/mcp_config.json on macOS or Linux, or %APPDATA%\\devin\\mcp_config.json on Windows. Legacy Cascade uses a different format. In Devin CLI, use devin mcp login mcpemails if prompted to authorize.',
  raycast: 'Run Install MCP Server in Raycast. Choose HTTP and Dynamic OAuth, name it MCPEmails and enter the server URL. Install it, then choose Sign In if prompted.',
  warp: 'Search for Open MCP Servers in Warp’s command palette. Add a remote Streamable HTTP server with the URL. Sign in with OAuth when prompted.',
  cline: 'In Cline, open MCP Servers. Add a remote Streamable HTTP server if available, or run the Cline CLI command below. Run cline mcp in Terminal and choose Authorize OAuth if offered.',
  jetbrains: 'Open Settings → Tools → AI Assistant → Model Context Protocol. Choose Add, select the HTTP connection and paste the JSON configuration below.',
  curl: 'For this inbox_list test, create a key with read:email only. In Bash with curl and jq installed, run the command below and enter the key at the hidden prompt. It prints only the inbox count.',
  cowork: 'Add MCPEmails to Claude once and it works in Cowork too. The button opens Claude in the browser with the name and URL filled in.',
  github_copilot: 'Open the shared link on your computer. The GitHub Copilot app shows the server for you to review. If it does not open, choose Customize, then MCP in the app and add a server of type HTTP with this URL. Then sign in to MCPEmails.',
  copilot_cli: 'Run this command in Terminal on your computer. Then start Copilot CLI and run /mcp auth mcpemails to sign in to MCPEmails.',
  grok_bot: 'Grok Bot opens with the message typed in. Send it, then sign in to MCPEmails when Grok Bot asks. Grok Bot needs a Premium, Super or Ultra plan.',
  openclaw: 'On the computer where OpenClaw runs, paste both lines in Terminal with the Gateway running. Open the printed link and approve in the browser. On a version older than 2026.12.1, run openclaw gateway stop first and openclaw gateway start afterwards.',
  hermes: 'Run this command in Terminal on the computer where Hermes Agent runs. On the approval page that opens, choose the access level (it starts on Read-only) and approve. Press Enter in Terminal to enable the tools, then start a new session in Hermes.',
  other: 'Add MCPEmails using this URL in a client that supports Streamable HTTP and OAuth with PKCE and dynamic registration. Sign in to MCPEmails and review access. If the client requires a fixed client secret, stop and check its setup options.',
};

export function clineCommand(url) {
  return 'cline mcp add mcpemails ' + url + ' --transport http';
}

export const keyAdvice = 'If OAuth is offered, sign in to MCPEmails. Otherwise, continue only if your client supports private request headers. Never paste credentials into chat or a shared configuration.';
export const createKey = 'On your computer, open API keys in MCPEmails and create a key with just the permissions you need.';
export const header = 'Set the Authorization header to “Bearer” followed by a space and your key. Keep the key private.';
