// HAND-MAINTAINED DATA.
//
// The single source of truth for the /docs/<client> setup pages.
//
// Every client below is one we already ship a verified in-product setup guide
// for: the roster, the auth method, the config field names and the official
// documentation link are lifted from MCP_CLIENTS in
// components/dashboard/Pages.jsx and the `clients.*` strings in
// messages/en/dashboard.json, which carry the standing rule that only clients
// verified to connect to a REMOTE MCP server BY URL are listed, each with
// steps read from that client's own current documentation.
//
// Two things follow from that rule and must be kept:
//
//  1. `auth` is per client and is not guessable. Claude, ChatGPT, Cursor,
//     VS Code, Devin Desktop (formerly Windsurf), Gemini CLI, Antigravity, Zed, Raycast and Warp run the OAuth 2.1
//     browser flow against /.well-known/oauth-authorization-server (RFC 7591
//     dynamic registration, authorization code + PKCE with S256, public
//     clients only). Cline, JetBrains, n8n and raw HTTP callers do not, and paste a
//     scoped API key into an Authorization header instead. Publishing the
//     wrong one of those two for a client sends the reader down a path that
//     cannot complete.
//
//  2. The config field names differ per client and are not interchangeable:
//     Cursor wants `url` under `mcpServers`, VS Code wants `type` + `url` +
//     `tools` under `mcpServers` in ~/.copilot/mcp-config.json (the older
//     .vscode/mcp.json used `servers` and is now labelled deprecated),
//     Devin Desktop (formerly Windsurf) and Antigravity want `serverUrl`,
//     Gemini CLI wants `httpUrl`, and Zed wants `url` under `context_servers`.
//
// Three optional fields are per language:
//
//   localized  { <locale>: { name, guide } } overrides for that language, where
//              the vendor uses another name or documentation there (Doubao is
//              豆包工作 in China). Read a client through localizedClient().
//   originals  locales whose page is its own text, not a translation of the
//              English one: other links, steps and questions. The parity test
//              checks such a file for structure instead of sameness.
//   home       the vendor's home language. The hub lists these clients first
//              for readers of it (homeFirst).
//
// Prose lives in src/lib/clients/content/<locale>/<slug>.json, deliberately
// NOT in a next-intl namespace: src/i18n/request.ts hands every marketing
// namespace to every marketing page, so putting every client's copy there
// would put all of it in the bundle of the home page too.

/**
 * The endpoint every one of these pages tells the reader to paste. Defined in
 * mcp-url.mjs (built from NEXT_PUBLIC_APP_URL, so staging points at staging)
 * and shared with install-links.mjs.
 */
export { MCP_URL } from './mcp-url.mjs';
import { CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';
import { INSTALL_COMMANDS, LOCAL_NAMES } from './install-links.mjs';

/** The groups on /docs/clients. Their headings are `hub.groups` in ui.mjs, by id. */
export const CLIENT_CATEGORIES = [
  { id: 'assistant', anchor: 'assistants' },
  { id: 'editor', anchor: 'editors' },
  { id: 'terminal', anchor: 'terminals' },
];

/** One server under `mcpServers`, as most desktop clients read it. */
const mcpServersJson = (server) => JSON.stringify({ mcpServers: { "mcpemails": server } }, null, 2);

/**
 * ~/.copilot/mcp-config.json, which VS Code, Copilot CLI and the GitHub Copilot
 * app share. GitHub's reference lists `tools` as required for a remote server,
 * and VS Code writes it too.
 */
const sharedCopilotConfig = (url) => `{
  "mcpServers": {
    "mcpemails": {
      "type": "http",
      "url": "${url}",
      "tools": ["*"]
    }
  }
}`;

export const ALL_CLIENTS = [
  {
    slug: 'claude',
    name: 'Claude',
    surface: 'claude.ai and Claude Desktop',
    category: 'assistant',
    logo: 'claude',
    color: '#D97757',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
    post: { key: 'claude', href: '/blog/connect-claude-to-email' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'],
  },
  {
    slug: 'claude-code',
    name: 'Claude Code',
    surface: 'the Claude Code CLI',
    category: 'terminal',
    logo: 'claude',
    color: '#D97757',
    auth: 'oauth',
    configFile: 'terminal',
    config: (url) => `claude mcp add --transport http mcpemails ${url}`,
    guide: 'https://code.claude.com/docs/en/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'codex',
    name: 'OpenAI Codex',
    shortName: 'Codex',
    surface: 'the Codex CLI, IDE extension and ChatGPT desktop app',
    category: 'terminal',
    logo: 'openai',
    color: '#000000',
    auth: 'oauth',
    configFile: 'terminal',
    config: (url) => `codex mcp add mcpemails --url ${url}`,
    guide: 'https://learn.chatgpt.com/docs/extend/mcp?surface=cli',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
    originals: ['zh'],
  },
  {
    slug: 'chatgpt',
    name: 'ChatGPT',
    surface: 'ChatGPT, through the Any Mailbox plugin or a custom MCP server on chatgpt.com',
    category: 'assistant',
    logo: 'chatgpt',
    color: '#000000',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://help.openai.com/en/articles/12584461',
    // The Any Mailbox listing in the ChatGPT plugin directory (null hides the
    // link and the page's directory steps; src/lib/connect/chatgpt.mjs).
    listingUrl: CHATGPT_DIRECTORY_LISTING_URL,
    post: { key: 'chatgpt', href: '/blog/connect-chatgpt-to-email' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'],
  },
  {
    slug: 'cowork',
    name: 'Claude Cowork',
    surface: 'Cowork in Claude Desktop and on the web',
    category: 'assistant',
    logo: 'claude',
    color: '#D97757',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh'],
  },
  {
    slug: 'gemini',
    name: 'Gemini',
    surface: 'the Gemini app, Customize, Connectors',
    category: 'assistant',
    logo: 'gemini',
    color: '#8E75B2',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://support.google.com/gemini/answer/17209137',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
  },
  {
    slug: 'grok',
    name: 'Grok',
    surface: 'Grok custom connectors on grok.com',
    category: 'assistant',
    logo: 'grok',
    color: '#000000',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://docs.grok.com/grok/connectors',
    // Grok Build in the terminal.
    fallbackCommand: INSTALL_COMMANDS.grok,
    fallbackGuide: 'https://docs.grok.com/build/features/mcp-servers',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
  },
  {
    slug: 'grok-bot',
    name: 'Grok Bot',
    surface: 'the Grok Bot app, through a prompt link or Connect apps',
    category: 'assistant',
    logo: 'grok',
    color: '#000000',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://docs.grok.com/grok-bot/computer-and-apps',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'le-chat',
    name: 'Mistral Vibe (Le Chat)',
    shortName: 'Vibe',
    surface: 'Mistral Vibe at chat.mistral.ai, formerly Le Chat',
    category: 'assistant',
    logo: 'mistral',
    color: '#FA520F',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://docs.mistral.ai/le-chat/knowledge-integrations/connectors/mcp-connectors',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'muse',
    name: 'Muse',
    surface: 'Meta Muse custom connectors and Muse Code',
    category: 'assistant',
    // A plain letter, in no brand colour: Meta requires approval for its marks.
    logo: 'muse',
    color: '#1F2937',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://www.meta.com/help/superintelligence/1687253048996149/',
    fallbackCommand: (url) => `muse mcp add mcpemails --url ${url} --user`,
    fallbackGuide: 'https://dev.meta.ai/docs/muse-code/extending',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'it', 'ko', 'zh'],
  },
  {
    slug: 'perplexity',
    name: 'Perplexity',
    surface: 'perplexity.ai custom connectors',
    category: 'assistant',
    logo: 'perplexity',
    color: '#1FB8CD',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors',
    // The Perplexity CLI.
    fallbackCommand: INSTALL_COMMANDS.perplexity,
    fallbackGuide: 'https://www.perplexity.ai/help-center/en/articles/11502712-local-and-remote-mcps-for-perplexity',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
  },
  {
    slug: 'cursor',
    name: 'Cursor',
    surface: 'the Cursor editor, now Grok Build',
    category: 'editor',
    logo: 'cursor',
    color: '#000000',
    auth: 'oauth',
    configFile: '~/.cursor/mcp.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "url": "${url}"
    }
  }
}`,
    guide: 'https://cursor.com/docs/mcp',
    post: { key: 'editors', href: '/blog/email-for-ai-agents-cursor-cline-vscode' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'vscode',
    name: 'VS Code',
    surface: 'GitHub Copilot agent mode in VS Code',
    category: 'editor',
    logo: 'vscode',
    color: '#0078D4',
    auth: 'oauth',
    configFile: '~/.copilot/mcp-config.json',
    config: sharedCopilotConfig,
    guide: 'https://code.visualstudio.com/docs/agent-customization/mcp-servers',
    post: { key: 'editors', href: '/blog/email-for-ai-agents-cursor-cline-vscode' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'github-copilot',
    name: 'GitHub Copilot',
    surface: 'the GitHub Copilot app, VS Code, Visual Studio and other editors with Copilot',
    category: 'editor',
    logo: 'githubcopilot',
    color: '#000000',
    // The app, VS Code, Visual Studio and the CLI sign in with OAuth. Copilot
    // on github.com takes a key instead; the page's second block covers it.
    auth: 'oauth',
    configFile: '~/.copilot/mcp-config.json',
    config: sharedCopilotConfig,
    guide: 'https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'cline',
    name: 'Cline',
    surface: 'the Cline extension for VS Code',
    category: 'editor',
    logo: 'cline',
    color: '#18181B',
    auth: 'apikey',
    configFile: null,
    config: null,
    guide: 'https://docs.cline.bot/mcp/configuring-mcp-servers',
    post: { key: 'editors', href: '/blog/email-for-ai-agents-cursor-cline-vscode' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'windsurf',
    name: 'Windsurf',
    surface: 'Cascade in Devin Desktop, formerly Windsurf',
    category: 'editor',
    logo: 'windsurf',
    color: '#0B100F',
    auth: 'oauth',
    // macOS and Linux path; on Windows it is %APPDATA%\devin\mcp_config.json.
    // Windsurf was renamed Devin Desktop on 2026-06-02; the slug stays.
    configFile: '~/.config/devin/mcp_config.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "serverUrl": "${url}"
    }
  }
}`,
    guide: 'https://docs.devin.ai/desktop/cascade/mcp',
    post: { key: 'editors', href: '/blog/email-for-ai-agents-cursor-cline-vscode' },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'gemini-cli',
    name: 'Gemini CLI',
    surface: 'the Gemini CLI',
    category: 'terminal',
    logo: 'gemini',
    color: '#8E75B2',
    auth: 'oauth',
    configFile: '~/.gemini/settings.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "httpUrl": "${url}"
    }
  }
}`,
    guide: 'https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'copilot-cli',
    name: 'GitHub Copilot CLI',
    shortName: 'Copilot CLI',
    surface: 'GitHub Copilot in the terminal',
    category: 'terminal',
    logo: 'githubcopilot',
    color: '#000000',
    auth: 'oauth',
    configFile: 'terminal',
    config: INSTALL_COMMANDS['copilot-cli'],
    guide: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers',
    locales: ['en', 'nb', 'es', 'fr', 'zh'],
  },
  {
    slug: 'antigravity',
    name: 'Antigravity',
    surface: 'Google Antigravity (app, IDE and CLI)',
    category: 'editor',
    logo: 'gemini',
    color: '#8E75B2',
    auth: 'oauth',
    configFile: '~/.gemini/config/mcp_config.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "serverUrl": "${url}"
    }
  }
}`,
    guide: 'https://antigravity.google/docs/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'zed',
    name: 'Zed',
    surface: 'the Zed Agent Panel',
    category: 'editor',
    logo: 'zed',
    color: '#084CCF',
    auth: 'oauth',
    configFile: 'settings.json',
    config: (url) => `{
  "context_servers": {
    "mcpemails": {
      "url": "${url}"
    }
  }
}`,
    guide: 'https://zed.dev/docs/ai/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'jetbrains',
    name: 'JetBrains',
    surface: 'AI Assistant in any JetBrains IDE that supports it',
    category: 'editor',
    logo: 'jetbrains',
    color: '#000000',
    auth: 'apikey',
    configFile: null,
    config: null,
    guide: 'https://www.jetbrains.com/help/ai-assistant/configure-an-mcp-server.html',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'raycast',
    name: 'Raycast',
    surface: 'Raycast AI',
    category: 'assistant',
    logo: 'raycast',
    color: '#FF6363',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://manual.raycast.com/ai/model-context-protocol',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'warp',
    name: 'Warp',
    surface: 'Warp agents',
    category: 'terminal',
    logo: 'warp',
    color: '#01A4FF',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://docs.warp.dev/agent-platform/capabilities/mcp/',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
  {
    slug: 'n8n',
    name: 'n8n',
    surface: 'the AI Agent node in n8n workflows',
    category: 'terminal',
    logo: 'n8n',
    color: '#EA4B71',
    auth: 'apikey',
    configFile: null,
    config: null,
    guide: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolmcp/',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'openclaw',
    name: 'OpenClaw',
    surface: 'OpenClaw agents, via the Gateway',
    category: 'assistant',
    logo: 'openclaw',
    color: '#E05540',
    auth: 'oauth',
    configFile: 'terminal',
    // Both lines go in one paste: `add` saves the server, `login` signs in.
    // Since OpenClaw 2026.12.1 the Gateway keeps running for both.
    config: (url) => [
      `openclaw mcp add mcpemails --url ${url} --transport streamable-http --auth oauth`,
      'openclaw mcp login mcpemails',
    ].join('\n'),
    guide: 'https://docs.openclaw.ai/tools/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja', 'zh'],
    originals: ['zh'],
  },
  // Added 2026-12-07 and held (HELD_CLIENTS below) until a real connection
  // test passes. Steps, field names and auth were read that day from each
  // client's own docs (URLs in `guide` and in the content files' _sources).
  // None has a glyph in components/dashboard/clientLogos.js, so the page shows
  // no logo tile rather than an invented one.
  {
    slug: 'kiro',
    name: 'Kiro',
    surface: 'the Kiro IDE and CLI',
    category: 'editor',
    logo: 'kiro',
    color: '#18181B',
    // Kiro registers by DCR and opens the browser sign-in (IDE and CLI). Kiro
    // Web and Mobile use headers instead; the page says so.
    auth: 'oauth',
    configFile: '~/.kiro/settings/mcp.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "url": "${url}"
    }
  }
}`,
    guide: 'https://kiro.dev/docs/mcp/configuration/',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'goose',
    name: 'Goose',
    surface: 'Goose, through a remote Streamable HTTP extension',
    category: 'terminal',
    logo: 'goose',
    color: '#18181B',
    // Goose gets a client ID by CIMD or DCR and signs in on a 127.0.0.1
    // callback. The field is `uri`, not `url`. Windows path:
    // %APPDATA%\Block\goose\config\config.yaml.
    auth: 'oauth',
    configFile: '~/.config/goose/config.yaml',
    config: (url) => `extensions:
  "mcpemails":
    type: streamable_http
    name: MCPEmails
    enabled: true
    uri: "${url}"
    headers: {}
    env_keys: []
    envs: {}
    timeout: 300`,
    guide: 'https://goose-docs.ai/docs/getting-started/using-extensions',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'open-webui',
    name: 'Open WebUI',
    surface: 'an MCP (Streamable HTTP) tool server in Open WebUI',
    category: 'assistant',
    logo: 'open-webui',
    color: '#18181B',
    // Auth "OAuth 2.1" is DCR. Its redirect is the instance's own address, so
    // a private-network instance falls back to Bearer with an API key.
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://docs.openwebui.com/features/extensibility/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'lm-studio',
    name: 'LM Studio',
    surface: 'mcp.json in LM Studio 0.3.17 or later',
    category: 'assistant',
    logo: 'lm-studio',
    color: '#18181B',
    // LM Studio's docs show a remote server with a headers object only and do
    // not mention OAuth, so this page uses a key.
    auth: 'apikey',
    configFile: 'mcp.json',
    config: (url) => `{
  "mcpServers": {
    "mcpemails": {
      "url": "${url}",
      "headers": {
        "Authorization": "Bearer mcpe_YOUR_API_KEY"
      }
    }
  }
}`,
    guide: 'https://lmstudio.ai/docs/app/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'de', 'pt', 'ja'],
  },
  {
    slug: 'hermes',
    name: 'Hermes Agent',
    shortName: 'Hermes',
    surface: 'Hermes Agent by Nous Research',
    category: 'assistant',
    logo: null,
    color: '#1F2937',
    auth: 'oauth',
    configFile: 'terminal',
    config: (url) => `hermes mcp add mcpemails --url ${url} --auth oauth`,
    guide: 'https://hermesagent.com/docs/user-guide/features/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'zh'],
  },
  {
    slug: 'manus',
    name: 'Manus',
    surface: 'Manus custom MCP servers',
    category: 'assistant',
    logo: null,
    color: '#111111',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://manus.im/docs/integrations/custom-mcp',
    // Released 2026-12-07: Add MCP by URL, OAuth via DCR, inbox_list called from a task.
    locales: ['en', 'nb', 'es', 'fr'],
  },
  {
    slug: 'copilot',
    name: 'Microsoft Copilot',
    surface: 'Copilot Studio agents and GitHub Copilot; the personal Copilot app takes no custom server',
    category: 'assistant',
    logo: 'copilot',
    color: '#0F6CBD',
    // The personal app takes no custom server (read 2026-12-26), so the page has
    // no install action. It says which Copilot does, and those sign in with OAuth.
    auth: 'oauth',
    configFile: null,
    config: null,
    // About Copilot's own connectors, so the page must not call it MCP documentation.
    guide: 'https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services',
    guideIsMcp: false,
    locales: ['en', 'nb', 'es', 'fr', 'de'],
  },
  {
    slug: 'copilot-studio',
    name: 'Microsoft Copilot Studio',
    shortName: 'Copilot Studio',
    surface: 'Copilot Studio agents, published to Microsoft 365 Copilot and Teams',
    category: 'assistant',
    logo: null,
    color: '#0F6CBD',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://learn.microsoft.com/microsoft-copilot-studio/mcp-add-existing-server-to-agent',
    locales: ['en', 'nb', 'es', 'fr'],
  },
  {
    slug: 'playmcp',
    name: 'Kakao PlayMCP',
    shortName: 'PlayMCP',
    surface: 'ChatGPT, Claude or OpenClaw, next to your PlayMCP toolbox',
    category: 'assistant',
    logo: null,
    color: '#FEE500',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://www.kakaocorp.com/page/detail/11817?lang=ENG',
    locales: ['en', 'nb', 'es', 'fr', 'ko'],
  },
  // The Chinese assistants. Links, labels and snippets: install-links.mjs.
  {
    slug: 'kimi',
    name: 'Kimi',
    surface: 'Kimi on the web, Kimi Work and Kimi Code',
    category: 'assistant',
    logo: 'kimi',
    color: '#000000',
    // The web app registers by DCR and opens the sign-in in a popup. The file
    // below is Kimi Code's (Windows: %USERPROFILE%\.kimi-code\mcp.json).
    auth: 'oauth',
    configFile: '~/.kimi-code/mcp.json',
    config: (url) => mcpServersJson({ url }),
    guide: 'https://www.kimi.com/en/help/plugins-and-skills/create',
    localized: { zh: { guide: 'https://www.kimi.com/help/plugins-and-skills/create' } },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'ko', 'de', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'workbuddy',
    name: 'WorkBuddy',
    surface: 'Tencent WorkBuddy custom connectors',
    category: 'assistant',
    logo: 'workbuddy',
    color: '#01C886',
    auth: 'oauth',
    configFile: '~/.workbuddy/mcp.json',
    config: (url) => mcpServersJson({ type: 'streamableHttp', url }),
    guide: 'https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector',
    localized: { zh: { guide: 'https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide' } },
    // WorkBuddy Code, formerly CodeBuddy.
    fallbackCommand: INSTALL_COMMANDS.codebuddy,
    fallbackGuide: 'https://www.codebuddy.ai/docs/cli/mcp',
    locales: ['en', 'nb', 'es', 'fr', 'zh'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'doubao',
    name: 'Doubao',
    surface: 'the Doubao Work desktop app, and Dola outside China',
    category: 'assistant',
    logo: null,
    color: '#1F2937',
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins',
    localized: { zh: { name: LOCAL_NAMES.zh.doubao } },
    locales: ['en', 'nb', 'es', 'fr', 'zh'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'deepseek',
    name: 'DeepSeek',
    surface: 'DeepSeek Harness, the DeepSeek desktop agent',
    category: 'assistant',
    logo: 'deepseek',
    color: '#4D6BFE',
    // The DeepSeek chat app and website take no MCP servers; Harness does.
    auth: 'oauth',
    configFile: null,
    config: null,
    guide: 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/client-ui-connectors/README.md',
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'de', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'qwenwork',
    name: 'QwenWork',
    surface: 'the QwenWork desktop app',
    category: 'assistant',
    logo: 'qwen',
    color: '#615CED',
    auth: 'oauth',
    configFile: null,
    config: (url) => mcpServersJson({ type: 'streamable-http', url }),
    guide: 'https://docs.qwenwork.ai/desktop/connectors',
    localized: { zh: { name: LOCAL_NAMES.zh.qwenwork, guide: 'https://docs.qwenwork.cn/features/connectors' } },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'qwen',
    name: 'Qwen',
    surface: 'the Qwen desktop apps',
    category: 'assistant',
    logo: 'qwen',
    color: '#615CED',
    // Both desktop apps document a header only, no browser sign-in.
    auth: 'apikey',
    configFile: null,
    config: (url) => mcpServersJson({ type: 'streamable-http', url, headers: { Authorization: 'Bearer mcpe_YOUR_API_KEY' } }),
    guide: 'https://p.qianwen.com/connector-guide/custom-mcp',
    localized: { zh: { name: LOCAL_NAMES.zh.qwen } },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'qwen-code',
    name: 'Qwen Code',
    surface: 'the Qwen Code CLI',
    category: 'terminal',
    logo: 'qwen',
    color: '#615CED',
    auth: 'oauth',
    configFile: 'terminal',
    config: INSTALL_COMMANDS['qwen-code'],
    guide: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/',
    localized: { zh: { guide: 'https://qwenlm.github.io/qwen-code-docs/zh/users/features/mcp/' } },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'de', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'trae',
    name: 'TRAE',
    surface: 'the TRAE editor, international and China editions',
    category: 'editor',
    logo: 'trae',
    color: '#000000',
    auth: 'oauth',
    configFile: null,
    config: (url) => mcpServersJson({ url }),
    guide: 'https://docs.trae.ai/ide/add-mcp-servers',
    localized: { zh: { guide: 'https://docs.trae.cn/ide_add-mcp-servers' } },
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'ja', 'ko', 'pt'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'cherry-studio',
    name: 'Cherry Studio',
    surface: 'the Cherry Studio desktop app',
    category: 'assistant',
    logo: 'cherrystudio',
    color: '#EA5E5D',
    // Cherry Studio signs in by OAuth when the server entry has no Authorization
    // header (src/main/ai/mcp/connections/ExternalMcpConnection.ts, 2026-12-26).
    auth: 'oauth',
    configFile: null,
    config: (url) => mcpServersJson({ type: 'streamableHttp', url }),
    guide: 'https://cherryai.com/docs/en/advanced-basic/extensions/mcp/',
    localized: { zh: { guide: 'https://cherryai.com.cn/docs/zh-cn/advanced-basic/extensions/mcp/' } },
    locales: ['en', 'nb', 'es', 'fr', 'zh'],
    originals: ['zh'],
    home: 'zh',
  },
  {
    slug: 'curl',
    name: 'curl and the raw API',
    shortName: 'curl',
    // The English words would stand in the middle of a translated heading.
    localized: Object.fromEntries(['nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'].map((l) => [l, { name: 'curl' }])),
    surface: 'any HTTP client, script or backend',
    category: 'terminal',
    logo: 'curl',
    color: '#073551',
    auth: 'apikey',
    configFile: 'terminal',
    config: (url) => `curl -X POST ${url} \\
  -H "Authorization: Bearer mcpe_YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
    guide: null,
    locales: ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja'],
  },
];

/**
 * Clients whose page is written but not public yet.
 *
 * A held client keeps its entry and copy in the repo, so the parity tests
 * keep checking them, but it has no route, no sitemap entry, no hub card
 * and no search entry. Hold a page only when its steps are known to be
 * wrong; remove the slug once they are fixed.
 *
 * Nothing is held. On 2026-12-07 the owner decided that a page written
 * from the client's own current docs ships without waiting for a live test:
 * the server follows the MCP spec, so a client that follows it connects.
 * Copy never says whether a client was tested. kiro, goose, open-webui,
 * lm-studio, hermes, copilot-studio and playmcp were released that day.
 */
export const HELD_CLIENTS = new Set([]);

/** Every public client, in registry order. */
export const CLIENTS = ALL_CLIENTS.filter((c) => !HELD_CLIENTS.has(c.slug));

const BY_SLUG = new Map(CLIENTS.map((c) => [c.slug, c]));

export function getClient(slug) {
  return BY_SLUG.get(slug) ?? null;
}

export function clientLocales(slug) {
  return getClient(slug)?.locales ?? [];
}

/**
 * A client as readers of one language know it: its `localized` name and
 * documentation link, where the entry has them. The same object otherwise.
 */
export function localizedClient(client, locale) {
  const own = client?.localized?.[locale];
  return own ? { ...client, ...own } : client;
}

/** Clients available in one locale, under their local names, in registry order. */
export function clientsForLocale(locale) {
  return CLIENTS.filter((c) => c.locales.includes(locale)).map((c) => localizedClient(c, locale));
}

/** `list` with the clients from this language's home market first, otherwise in the same order. */
export function homeFirst(list, locale) {
  return [...list.filter((c) => c.home === locale), ...list.filter((c) => c.home !== locale)];
}

/**
 * Pages a reader of one page may need instead: the same product family (five
 * products are called Copilot), and for the personal Copilot app, which takes
 * no custom server, the two assistants its page sends people to. Shown beside
 * the setup steps, in the page's Markdown copy and on the mailbox guides
 * (client-guides.mjs). The texts name these pages but cannot link them, so this
 * is the one place the links come from.
 */
const SEE_ALSO = {
  claude: ['claude-code', 'cowork'],
  chatgpt: ['codex'],
  codex: ['chatgpt'],
  gemini: ['gemini-cli', 'antigravity'],
  'gemini-cli': ['antigravity', 'gemini'],
  grok: ['grok-bot', 'cursor'],
  'grok-bot': ['grok', 'cursor'],
  cursor: ['vscode', 'grok-bot'],
  vscode: ['github-copilot', 'cursor'],
  'github-copilot': ['vscode', 'copilot-cli'],
  'copilot-cli': ['github-copilot', 'claude-code'],
  copilot: ['copilot-studio', 'github-copilot', 'claude', 'chatgpt'],
  'copilot-studio': ['copilot'],
};

/** The see-also pages of one client that exist in `locale`, under their local names. */
export function seeAlsoClients(slug, locale = 'en') {
  return (SEE_ALSO[slug] ?? [])
    .map(getClient)
    .filter((c) => c?.locales.includes(locale))
    .map((c) => localizedClient(c, locale));
}

/**
 * Sibling links for one client page.
 *
 * Same reasoning as the provider pages: with this site's backlink profile a
 * page reachable only from the sitemap is a page that does not get crawled
 * often enough to rank, so every page seeds the next few in its silo. Rotate
 * by slug so each page in a category seeds a different slice, then top up from
 * the other categories rather than shipping a stub list. The see-also pages
 * have a list of their own on the page, so they are left out here.
 */
export function relatedClients(slug, locale = 'en', limit = 6) {
  const self = getClient(slug);
  if (!self) return [];
  const listed = [slug, ...(SEE_ALSO[slug] ?? [])];
  const pool = clientsForLocale(locale).filter((c) => !listed.includes(c.slug));

  const rotate = (list) => {
    const start = Math.max(0, list.findIndex((c) => c.slug > slug));
    return [...list.slice(start), ...list.slice(0, start)];
  };

  const out = rotate(pool.filter((c) => c.category === self.category)).slice(0, limit);
  const taken = new Set(out.map((c) => c.slug));
  for (const c of rotate(pool.filter((x) => x.category !== self.category))) {
    if (out.length >= limit) break;
    if (!taken.has(c.slug)) {
      out.push(c);
      taken.add(c.slug);
    }
  }
  return out;
}
