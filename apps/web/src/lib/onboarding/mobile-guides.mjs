// These instructions travel in plain-text shares as well as the phone UI.
// Only public server addresses and commands belong here. Never include grants.
export function mobileConfig(client, url) {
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

export const desktopSteps = {
  windsurf: 'For Windsurf users on Devin Desktop with Devin Local 3.6 or later, merge this configuration into ~/.config/devin/mcp_config.json on macOS or Linux, or %APPDATA%\\devin\\mcp_config.json on Windows. Legacy Cascade uses a different format.',
  raycast: 'Run Install MCP Server in Raycast. Choose HTTP, name it MCPEmails and enter the server URL. Sign in with OAuth when prompted.',
  warp: 'Search for Open MCP Servers in Warp’s command palette. Add a remote Streamable HTTP server with the URL. Sign in with OAuth when prompted.',
  cline: 'In Cline, open MCP Servers. Add a remote Streamable HTTP server with the URL, if available.',
  jetbrains: 'Open Settings → Tools → AI Assistant → Model Context Protocol. Add a Streamable HTTP server using the URL.',
  curl: 'Configure a Streamable HTTP client with this URL. To check access, call inbox_list with an empty arguments object using tools/call.',
  other: 'In an assistant that supports Streamable HTTP and OAuth, add MCPEmails using this URL.',
};

export const keyAdvice = 'If OAuth is offered, sign in to MCPEmails. Otherwise, continue only if your client supports private request headers. Never paste credentials into chat or a shared configuration.';
export const createKey = 'On your computer, open API keys in MCPEmails and create a key with just the permissions you need.';
export const header = 'Set the Authorization header to “Bearer” followed by a space and your key. Keep the key private.';
