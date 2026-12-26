// Compare the original URI byte for byte. URL normalization, extra parameters,
// alternate ports and other tenants' callback IDs must never expand this list.
// Sources: production registrations and published OAuth client metadata.
const direct = new Map<string, string>([
  ['https://www.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://www.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://enterprise.perplexity.ai/rest/connections/oauth_callback', 'Perplexity'],
  ['https://enterprise.perplexity.com/rest/connections/oauth_callback', 'Perplexity'],
  ['https://production.gateway.api.brainlogic.ai/api/v1/oauth/mcp/user/callback', 'Zapia'],
  ['https://api.mira.top/api/v1/mcp/oauth/callback', 'Mira'],
  ['https://app.notion.com/workflows/mcp/oauth/callback', 'Notion'],
  ['https://antigravity.google/oauth-callback', 'Google Antigravity'],
  ['https://platform.muse.ai/oauth/credential-test/callback', 'Muse'],
  ['https://poke.com/api/v1/mcp/callback', 'Poke'],
  ['https://api.lindy.ai/api/oauth2/remoteMcpAuth/callback', 'Lindy'],
  ['https://mammouth.ai/api/mcp/oauth/callback', 'Mammouth AI'],
  ['https://abacus.ai/oauth/callback', 'Abacus.AI'],
  ['https://tasklet.ai/oauth2callback', 'Tasklet'],
  ['https://app.magai.co/api/custom-mcp/oauth/callback', 'Magai'],
  ['https://api.today.ai/v1/mcp-oauth/callback', 'Today'],
  ['https://app.kiro.dev/agent/mcp/callback', 'Kiro'],
  ['https://linear.app/connect/mcp/callback', 'Linear'],
  ['https://www.genspark.ai/api/mcp/oauth/callback', 'Genspark'],
  ['https://www.typingmind.com', 'TypingMind'],
  ['https://www.typingmind.com/', 'TypingMind'],
  ['https://app.lilbird.co/mcp/oauth/callback', 'Littlebird'],
  ['https://api.viktor.com/api/mcp/callback', 'Viktor'],
]);

// These destinations can broker access for someone else's integration.
// Verify the platform only. Never promote a registrant's name to the heading.
const platforms = new Map<string, string>([
  ['https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect', 'Microsoft Teams'],
  ['https://app.langdock.com/api/integrations/7ed06028-82eb-4605-9131-718de9d8baa2/callback', 'Langdock'],
  ['https://app.base44.com/api/user/mcp-connections/oauth/callback', 'Base44'],
  ['https://backend.composio.dev/api/v3/toolkits/auth/callback', 'Composio'],
  ['https://backend.composio.dev/api/v1/auth-apps/add', 'Composio'],
  ['https://auth.smithery.ai/connect', 'Smithery'],
  ['https://connect.smithery.ai/oauth/callback', 'Smithery'],
  ['https://glama.ai/mcp/inspector/oauth/callback', 'Glama'],
  ['https://glama.ai/api/app/mcp/oauth/callback', 'Glama'],
  ['https://docs.superhuman.com/packsAuth/oauth2', 'Superhuman / Coda'],
  ['https://docs.superhuman.com/packsAuth/oauth2/76079', 'Superhuman / Coda'],
  ['https://zapier.com/dashboard/auth/oauth/return/App222157CLIAPI/', 'Zapier'],
  ['https://console.volcengine.com/api/top/ark/cn-beijing/2024-01-01/VaultOAuthCallback', 'Volcengine Ark'],
]);

export function verifiedCallback(uri: string) {
  const platform = platforms.get(uri);
  if (platform) return { label: platform, shared: true };
  const label = direct.get(uri);
  return label ? { label, shared: false } : null;
}
