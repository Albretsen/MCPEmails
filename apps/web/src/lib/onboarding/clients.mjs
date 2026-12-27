/**
 * The AI-app choice in the /onboarding flow (owner feedback F1).
 *
 * There is never a "pick your AI" screen. Every step shows a chip,
 * "Using Claude · Change", and the choice is INFERRED, in this order
 * (inferOnboardingClient):
 *
 *   1. `?client=` on the URL (carried through signup by intent-carry.mjs)
 *   2. the choice already stored on the workspace (`workspaces.onboarding_client`,
 *      written by the chip, by /authorize for a connector-first user, or by the
 *      MCP server on the first tool call)
 *   3. the OAuth client a connector-first user arrived through (the caller
 *      passes it; /authorize stores it as (2) as well)
 *   4. where the signup came from (`workspaces.acquisition_source` /
 *      `acquisition_referrer`: claude.ai, chatgpt.com, a connector install)
 *   5. Claude; in mainland China, where Claude and ChatGPT are not offered,
 *      "Other app" with the list of apps open
 *
 * Client-safe: no imports, no server code. The ids are the values the
 * `workspaces_onboarding_client_check` constraint and the product funnel
 * category CHECK accept (20261226230000_ai_platform_onboarding_clients.sql
 * added the newest ones), and ONBOARDING_CLIENTS in state.ts. `gemini` is the
 * Gemini app; `gemini_cli` is the terminal tool, which `gemini` meant before
 * 2026-12-26.
 */

/** The first apps listed, in display order: the assistants, then coding tools. */
export const PRIMARY_CHIP_CLIENTS = Object.freeze([
  'claude', 'chatgpt', 'gemini', 'muse', 'grok', 'perplexity',
  'claude_code', 'cursor', 'vscode', 'codex',
]);

/** Behind "More". Every other client the dashboard guide knows, "Other app" last. */
export const MORE_CHIP_CLIENTS = Object.freeze([
  'cowork', 'kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'cherry_studio',
  'copilot', 'github_copilot', 'copilot_cli', 'gemini_cli', 'qwen_code', 'grok_bot', 'trae',
  'cline', 'windsurf', 'zed', 'jetbrains', 'raycast', 'warp', 'openclaw', 'hermes', 'curl', 'other',
]);

export const CHIP_CLIENTS = Object.freeze([...PRIMARY_CHIP_CLIENTS, ...MORE_CHIP_CLIENTS]);

/** The default when nothing says otherwise. */
export const DEFAULT_CHIP_CLIENT = 'claude';

/**
 * Display names. Product names, so they are not translated (the words around
 * them, "Using", "Change", "More", live in messages/<locale>/onboarding.json).
 */
export const CHIP_CLIENT_LABELS = Object.freeze({
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  claude_code: 'Claude Code',
  cursor: 'Cursor',
  vscode: 'VS Code',
  muse: 'Muse',
  cline: 'Cline',
  windsurf: 'Windsurf',
  gemini: 'Gemini',
  gemini_cli: 'Gemini CLI',
  zed: 'Zed',
  jetbrains: 'JetBrains',
  raycast: 'Raycast',
  warp: 'Warp',
  curl: 'API / curl',
  cowork: 'Claude Cowork',
  codex: 'Codex',
  grok: 'Grok',
  grok_bot: 'Grok Bot',
  perplexity: 'Perplexity',
  copilot: 'Microsoft Copilot',
  github_copilot: 'GitHub Copilot',
  copilot_cli: 'GitHub Copilot CLI',
  kimi: 'Kimi',
  workbuddy: 'WorkBuddy',
  doubao: 'Doubao',
  deepseek: 'DeepSeek',
  qwenwork: 'QwenWork',
  qwen: 'Qwen',
  qwen_code: 'Qwen Code',
  trae: 'TRAE',
  cherry_studio: 'Cherry Studio',
  openclaw: 'OpenClaw',
  hermes: 'Hermes Agent',
  // Not a product. English here for the emails; the app shows the translated
  // `chip.other` (useClientName in components/onboarding/ClientChip.jsx).
  other: 'Other app',
});

/** Names a product uses in one language only (LOCAL_NAMES in clients/install-links.mjs). */
export const CHIP_LOCAL_LABELS = Object.freeze({
  zh: Object.freeze({ doubao: '豆包工作', qwenwork: '千问办公', qwen: '千问' }),
});

/** Words in the small line under an app's name, for readers who should not meet them in English. */
const SUB_WORDS = Object.freeze({
  zh: Object.freeze({ Desktop: '桌面版', Web: '网页版', Terminal: '终端', Plugins: '插件', Connectors: '连接器', Agents: '智能体', Tencent: '腾讯' }),
});

/** The Chinese apps: the ones listed first, then the ones that open "More". */
const CHINA_PRIMARY = Object.freeze(['kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'trae']);
const CHINA_NEXT = Object.freeze(['qwen', 'qwen_code', 'cherry_studio']);
/** Not offered in mainland China: still on the list, at the end. */
const NOT_IN_CHINA = Object.freeze(['claude', 'chatgpt', 'cowork', 'claude_code', 'codex']);

const baseLanguage = (locale) => (typeof locale === 'string' ? locale.toLowerCase().split(/[-_]/)[0] : 'en');

/** `sub` for this reader: 'Desktop · Web' is 桌面版 · 网页版 in Chinese. Product and screen names stay. */
export function clientSub(sub, locale) {
  const words = SUB_WORDS[baseLanguage(locale)];
  return words ? sub.split(' · ').map((part) => words[part] ?? part).join(' · ') : sub;
}

const isChina = (country) => typeof country === 'string' && country.toUpperCase() === 'CN';

/**
 * Which apps come first, for the chip's menu and the dashboard picker.
 *
 *   signed up from mainland China   the Chinese apps and "Other app" first
 *   any other Chinese reader        Claude and ChatGPT, then the Chinese apps
 *   everyone else                   PRIMARY_CHIP_CLIENTS
 *
 * `country` is workspaces.acquisition_country (ISO 3166-1 alpha-2) or null.
 * Both lists together always hold every chip client once.
 *
 * @param {{ locale?: unknown, country?: unknown }} [reader]
 * @returns {{ primary: string[], more: string[] }}
 */
export function chipClientOrder({ locale, country } = {}) {
  const china = isChina(country);
  if (!china && baseLanguage(locale) !== 'zh') return { primary: [...PRIMARY_CHIP_CLIENTS], more: [...MORE_CHIP_CLIENTS] };
  const primary = china ? [...CHINA_PRIMARY, 'other'] : ['claude', 'chatgpt', ...CHINA_PRIMARY];
  const last = china ? NOT_IN_CHINA : [];
  const lead = [...primary, ...CHINA_NEXT];
  const rest = CHIP_CLIENTS.filter((id) => !lead.includes(id) && !last.includes(id));
  return { primary, more: [...CHINA_NEXT, ...rest, ...last] };
}

/** Did this person sign up where Claude and ChatGPT are not offered? */
export function startsWithAppList(client, country) {
  return client === 'other' && isChina(country);
}

const CHIP_SET = new Set(CHIP_CLIENTS);

/** The id when it is one the chip offers, else null. Never throws. */
export function normalizeChipClient(value) {
  return typeof value === 'string' && CHIP_SET.has(value) ? value : null;
}

/** "Claude", "VS Code", ... for a chip id; the default's label for anything else. */
export function chipClientLabel(id, locale = 'en') {
  const known = normalizeChipClient(id) ?? DEFAULT_CHIP_CLIENT;
  return CHIP_LOCAL_LABELS[baseLanguage(locale)]?.[known] ?? CHIP_CLIENT_LABELS[known];
}

const EIGHT = 'nb es fr zh de pt ja';
/**
 * The setup page of each chip client: [slug under /docs, languages besides
 * English]. A short copy of the registry (clients/clients.mjs), which is too
 * big for this bundle; clients.test.mjs compares the two. A client that is not
 * here has no page.
 */
const GUIDES = Object.freeze({
  claude: ['claude', `${EIGHT} it ko`],
  chatgpt: ['chatgpt', `${EIGHT} it ko`],
  cowork: ['cowork', `${EIGHT} it ko`],
  gemini: ['gemini', EIGHT],
  muse: ['muse', `${EIGHT} it ko`],
  grok: ['grok', EIGHT],
  perplexity: ['perplexity', EIGHT],
  claude_code: ['claude-code', EIGHT],
  cursor: ['cursor', EIGHT],
  vscode: ['vscode', EIGHT],
  codex: ['codex', EIGHT],
  gemini_cli: ['gemini-cli', EIGHT],
  cline: ['cline', EIGHT],
  windsurf: ['windsurf', EIGHT],
  zed: ['zed', EIGHT],
  jetbrains: ['jetbrains', EIGHT],
  raycast: ['raycast', EIGHT],
  warp: ['warp', EIGHT],
  curl: ['curl', EIGHT],
  openclaw: ['openclaw', EIGHT],
  hermes: ['hermes', 'nb es fr zh'],
  copilot: ['copilot', 'nb es fr de'],
  github_copilot: ['github-copilot', EIGHT],
  copilot_cli: ['copilot-cli', 'nb es fr zh'],
  grok_bot: ['grok-bot', 'nb es fr de pt ja'],
  kimi: ['kimi', `${EIGHT} ko`],
  workbuddy: ['workbuddy', 'nb es fr zh'],
  doubao: ['doubao', 'nb es fr zh'],
  deepseek: ['deepseek', EIGHT],
  qwenwork: ['qwenwork', 'nb es fr zh ja pt'],
  qwen: ['qwen', 'nb es fr zh ja pt'],
  qwen_code: ['qwen-code', EIGHT],
  trae: ['trae', 'nb es fr zh ja ko pt'],
  cherry_studio: ['cherry-studio', 'nb es fr zh'],
});

/**
 * The client's setup page in the reader's language, in English when that
 * language has none, or null when the client has no page.
 */
export function guidePath(id, locale = 'en') {
  const guide = GUIDES[normalizeChipClient(id)];
  if (!guide) return null;
  const language = baseLanguage(locale);
  return `${guide[1].split(' ').includes(language) ? `/${language}` : ''}/docs/${guide[0]}`;
}

/**
 * The chip id for an `acquisition_source` / `acquisition_referrer` value
 * (the closed list in 20261022180000_acquisition_connector_sources.sql and
 * 20261226214512_acquisition_sources_china.sql). `yuanbao`, `wenxin` and
 * `meta_ai` are assistants that cannot add a server, so they start nothing.
 */
export function chipClientFromAcquisition(value) {
  if (typeof value !== 'string') return null;
  switch (value) {
    case 'claude':
    case 'claude_directory':
    case 'connector_claude':
      return 'claude';
    case 'chatgpt':
    case 'chatgpt_directory':
    case 'connector_chatgpt':
      return 'chatgpt';
    case 'cursor':
    case 'cursor_directory':
    case 'connector_cursor':
      return 'cursor';
    case 'connector_vscode':
    case 'copilot':
      return 'vscode';
    case 'gemini':
    case 'grok':
    case 'perplexity':
    case 'muse':
    case 'kimi':
    case 'doubao':
    case 'deepseek':
    case 'qwen':
      return value;
    default:
      return null;
  }
}

/** Desktop and IDE clients redirect to their own URL schemes. */
const CLIENT_SCHEMES = Object.freeze({
  'cursor:': 'cursor',
  'vscode:': 'vscode',
  'vscode-insiders:': 'vscode',
  'workbuddy:': 'workbuddy',
  'workbuddy-ai:': 'workbuddy',
  'codebuddy:': 'workbuddy',
  'trae:': 'trae',
  'trae-cn:': 'trae',
  'grokbot:': 'grok_bot',
  'github-app:': 'github_copilot',
});

/**
 * The chip id for a host, from a referrer URL or an OAuth redirect_uri.
 * Accepts a full URL or a bare host. Unknown or malformed input is null.
 */
export function chipClientFromUrl(value) {
  if (typeof value !== 'string' || value === '') return null;
  let host = '';
  let protocol = '';
  let path = '';
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    host = url.hostname.toLowerCase();
    protocol = url.protocol;
    path = url.pathname;
  } catch {
    return null;
  }
  if (Object.hasOwn(CLIENT_SCHEMES, protocol)) return CLIENT_SCHEMES[protocol];
  const is = (domain) => host === domain || host.endsWith(`.${domain}`);
  if (is('claude.ai') || is('claude.com') || is('anthropic.com')) return 'claude';
  if (is('chatgpt.com') || is('openai.com')) return 'chatgpt';
  if (is('muse.ai') || host === 'agent.meta.ai') return 'muse';
  if (is('cursor.com') || is('cursor.sh')) return 'cursor';
  if (is('windsurf.com') || is('codeium.com')) return 'windsurf';
  if (is('raycast.com')) return 'raycast';
  if (is('warp.dev')) return 'warp';
  if (is('zed.dev')) return 'zed';
  if (is('grok.com')) return 'grok';
  if (is('perplexity.ai')) return 'perplexity';
  // The Gemini app's sign-in returns to this one host, never to another
  // googleusercontent.com name (those serve arbitrary content).
  if (host === 'gemini.google.com' || host === 'oauth-redirect.googleusercontent.com') return 'gemini';
  if (is('kimi.ai') || is('kimi.com')) return 'kimi';
  if (is('deepseek.com')) return 'deepseek';
  if (is('doubao.com')) return 'doubao';
  if (is('qianwen.com') || is('qwen.ai')) return 'qwen';
  // github.com is mostly repositories; only the Copilot pages are the app.
  if (host === 'github.com' && /^\/copilot(\/|$)/.test(path)) return 'github_copilot';
  return null;
}

/**
 * The signup page's context when an AI app's connect flow sent the visitor
 * there (`/signup?redirect=/authorize?...`): { app } with the app's display
 * name from the OAuth redirect_uri or client_id, or app null when unknown.
 * Null when `redirect` is not an /authorize URL.
 */
export function authorizeSignupContext(redirect) {
  if (typeof redirect !== 'string' || !redirect.startsWith('/authorize')) return null;
  let params;
  try {
    params = new URL(redirect, 'https://mcpemails.com').searchParams;
  } catch {
    return { app: null };
  }
  const id = chipClientFromUrl(params.get('redirect_uri') ?? '') ?? chipClientFromUrl(params.get('client_id') ?? '');
  return { app: id ? chipClientLabel(id) : null };
}

/**
 * Client name (lower case) -> chip id, first match wins, so the order matters:
 * a tool of a family comes before the family ("claude-code" before "claude",
 * "gemini-cli" before "gemini", "qwenwork" before "qwen"), and "cursor" before
 * "vscode". Names marked (seen) are what production handshakes and
 * registrations report; the others are the vendor's own product name.
 *
 * Twin: CLIENT_NAMES in supabase/functions/mcp-server/client-label.ts, which
 * reads the same names from a User-Agent, handshake or key name.
 *
 * @type {ReadonlyArray<readonly [RegExp, string | null]>}
 */
const HANDSHAKE_NAMES = Object.freeze([
  [/claude[-_ ]code/, 'claude_code'],
  [/claude|anthropic/, 'claude'],
  // "codex-mcp-client" (seen) is sent by Codex and by ChatGPT connectors, so
  // the name alone settles nothing. "openai-mcp (Codex)" (seen) is Codex.
  [/^codex-mcp-client/, null],
  [/\bcodex\b/, 'codex'],
  [/openai|chatgpt/, 'chatgpt'],
  // Muse Code 1.4.28 identifies itself as 'tbh' (seen).
  [/^tbh$|\bmuse\b/, 'muse'],
  [/cursor/, 'cursor'],
  [/grok[-_ ]?bot/, 'grok_bot'],
  // Grok on the web calls itself connectors-manager (seen).
  [/^connectors-manager|\bgrok\b/, 'grok'],
  [/perplexity/, 'perplexity'],
  // "Kimi", "kimi-code (<server>)" (seen).
  [/\bkimi\b/, 'kimi'],
  // "WorkBuddy Connector", "CodeBuddy" (seen).
  [/workbuddy|codebuddy/, 'workbuddy'],
  // "Doubao MCP Client", "DoubaoWork MCP Client" (seen); Dola is the app abroad.
  [/doubao|\bdola\b/, 'doubao'],
  [/qwen[-_ ]?work/, 'qwenwork'],
  // "Qwen Code MCP Client" (seen).
  [/qwen[-_ ]?code/, 'qwen_code'],
  [/qwen|qianwen/, 'qwen'],
  // "DeepSeek Harness".
  [/deepseek/, 'deepseek'],
  [/(^|[^a-z])trae($|[^a-z])/, 'trae'],
  [/cherry[-_ ]?studio/, 'cherry_studio'],
  [/openclaw/, 'openclaw'],
  [/\bhermes\b/, 'hermes'],
  [/windsurf|codeium/, 'windsurf'],
  [/cline/, 'cline'],
  [/visual studio code|vscode/, 'vscode'],
  // "copilot-cli" (seen) is the runtime the terminal tool, the GitHub Copilot
  // app and VS Code share, so it names the family and not one of the three.
  [/(microsoft|m365|365)[-_ ]?copilot|copilot[-_ ]?studio/, 'copilot'],
  [/copilot|^github\/autopilot/, 'github_copilot'],
  [/gemini[-_ ]cli/, 'gemini_cli'],
  [/gemini/, 'gemini'],
  [/zed/, 'zed'],
  [/jetbrains|intellij/, 'jetbrains'],
  [/raycast/, 'raycast'],
  [/warp/, 'warp'],
]);

/**
 * The chip id for an MCP `initialize` clientInfo.name, as stored in
 * `mcp_client_capabilities.client_name` ("claude-ai", "Claude Code",
 * "openai-mcp", "Visual Studio Code", "cursor-vscode", ...). Null when it names
 * nothing we know.
 *
 * @param {unknown} name
 * @returns {string | null}
 */
export function chipClientFromHandshakeName(name) {
  if (typeof name !== 'string') return null;
  const n = name.trim().toLowerCase();
  const hit = HANDSHAKE_NAMES.find(([pattern]) => pattern.test(n));
  return hit ? hit[1] : null;
}

/**
 * Pick the chip's starting client. Every input is optional and untrusted.
 *
 * @param {{
 *   param?: unknown,              // ?client= on the /onboarding URL
 *   stored?: unknown,             // workspaces.onboarding_client
 *   oauthRedirectUri?: unknown,   // a connector-first user's OAuth redirect_uri
 *   acquisitionSource?: unknown,  // workspaces.acquisition_source
 *   acquisitionReferrer?: unknown,// workspaces.acquisition_referrer
 *   referrer?: unknown,           // document.referrer / a raw referrer URL
 *   country?: unknown,            // workspaces.acquisition_country
 * }} input
 * @returns {{ client: string, source: 'param'|'stored'|'oauth'|'acquisition'|'referrer'|'default' }}
 */
export function inferOnboardingClient(input = {}) {
  const param = normalizeChipClient(input.param);
  if (param) return { client: param, source: 'param' };
  const stored = normalizeChipClient(input.stored);
  if (stored) return { client: stored, source: 'stored' };
  const oauth = chipClientFromUrl(input.oauthRedirectUri);
  if (oauth) return { client: oauth, source: 'oauth' };
  const acquisition = chipClientFromAcquisition(input.acquisitionSource) ?? chipClientFromAcquisition(input.acquisitionReferrer);
  if (acquisition) return { client: acquisition, source: 'acquisition' };
  const referrer = chipClientFromUrl(input.referrer);
  if (referrer) return { client: referrer, source: 'referrer' };
  return { client: isChina(input.country) ? 'other' : DEFAULT_CHIP_CLIENT, source: 'default' };
}
