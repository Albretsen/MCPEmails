import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getInstallAction, decodeInstallTarget, installSlug, INSTALLABLE_CLIENTS, docsPageInstallAction,
  claudeInstallHref, cursorInstallHref, vscodeInstallHref, gooseInstallHref, cursorWebInstallHref, vscodeWebInstallHref, INSTALL_COMMANDS,
  githubCopilotInstallHref, visualStudioInstallHref,
  LOCAL_NAMES,
  setupInstallAction,
} from './install-links.mjs';
import { MCP_URL, PRODUCTION_MCP_URL } from './mcp-url.mjs';
import { MCP_URL as CLIENTS_MCP_URL, CLIENTS, clientsForLocale, getClient, homeFirst, localizedClient } from './clients.mjs';
import { CHATGPT_DIRECTORY_LISTING_URL } from '../connect/chatgpt.mjs';
import { EVENT_SCHEMA } from '../analytics.mjs';
import { clientUi } from './ui.mjs';

const ALL_LOCALES = ['en', 'de', 'pt', 'ja', 'it', 'ko', 'fr', 'es', 'nb', 'zh'];
const STAGING_MCP_URL = 'https://staging.example.test/api/mcp';

/** Every MCP URL an action could hand the reader: its target, its other links and each copied value that has one. */
function targets(action) {
  const out = [decodeInstallTarget(action)];
  for (const { href } of [action.alt, ...(action.more ?? [])].filter(Boolean)) out.push(decodeInstallTarget({ kind: 'link', href }));
  for (const field of action.copy ?? []) {
    if (field.key !== 'name') out.push(decodeInstallTarget({ kind: 'copy', copy: [field] }));
  }
  if (action.copyOnOpen) out.push(decodeInstallTarget({ kind: 'copy', copy: [{ value: action.copyOnOpen }] }));
  return out;
}

test('one MCP URL: clients.mjs re-exports mcp-url.mjs, and it is production when no APP_URL is set', () => {
  assert.equal(CLIENTS_MCP_URL, MCP_URL);
  if (!process.env.NEXT_PUBLIC_APP_URL) assert.equal(MCP_URL, PRODUCTION_MCP_URL);
});

test('every installable client decodes back to the live MCP URL', () => {
  for (const slug of INSTALLABLE_CLIENTS) {
    const action = getInstallAction(slug);
    assert.ok(action, slug);
    assert.ok(['link', 'command', 'copy', 'steps'].includes(action.kind), slug);
    assert.ok(action.label, slug);
    if (action.kind === 'steps') continue;
    for (const target of targets(action)) assert.equal(target, MCP_URL, slug);
  }
});

test('Claude prefill link matches the documented shape', () => {
  assert.equal(
    claudeInstallHref(PRODUCTION_MCP_URL),
    'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp',
  );
  const a = getInstallAction('claude');
  assert.equal(a.label, 'Add to Claude');
  assert.match(a.note, /one custom connector/);
});

test('Cursor link carries raw base64 of {"url": ...}', () => {
  assert.equal(
    cursorInstallHref(PRODUCTION_MCP_URL),
    'cursor://anysphere.cursor-deeplink/mcp/install?name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9',
  );
});

test('VS Code link is vscode:mcp/install with URL-encoded name/type/url JSON, plus Insiders', () => {
  const href = vscodeInstallHref(PRODUCTION_MCP_URL);
  assert.ok(href.startsWith('vscode:mcp/install?'));
  assert.deepEqual(JSON.parse(decodeURIComponent(href.split('?')[1])), { name: 'mcpemails', type: 'http', url: PRODUCTION_MCP_URL });
  assert.ok(vscodeInstallHref(PRODUCTION_MCP_URL, { insiders: true }).startsWith('vscode-insiders:mcp/install?'));
  assert.equal(getInstallAction('vscode').label, 'Install in VS Code');
});

test('GitHub Copilot: the app, VS Code and Visual Studio, in that order', () => {
  const app = githubCopilotInstallHref(PRODUCTION_MCP_URL);
  assert.equal(app, 'https://github.com/copilot/app/launch?open=ghapp%3A%2F%2Fmcp%2Finstall%3F%257B%2522name%2522%253A%2522mcpemails%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fmcpemails.com%252Fapi%252Fmcp%2522%257D');
  assert.equal(visualStudioInstallHref(PRODUCTION_MCP_URL), 'https://vs-open.link/mcp-install?%7B%22name%22%3A%22mcpemails%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp%22%7D');
  const a = getInstallAction('github-copilot', { mcpUrl: PRODUCTION_MCP_URL });
  assert.deepEqual([a, ...a.more].map(({ href, label }) => [href, label]), [
    [app, 'Install in the GitHub Copilot app'],
    [vscodeInstallHref(PRODUCTION_MCP_URL), 'Install in VS Code'],
    [visualStudioInstallHref(PRODUCTION_MCP_URL), 'Install in Visual Studio'],
  ]);
  assert.ok(a.desktop && a.phoneNote);
  // A launch link that opens something else in the app is not an install link.
  assert.equal(decodeInstallTarget({ kind: 'link', href: 'https://github.com/copilot/app/launch?open=ghapp%3A%2F%2Fgithub.com%2Fa%2Fb' }), null);
  // Nor is the right link on another host.
  assert.equal(decodeInstallTarget({ kind: 'link', href: app.replace('https://github.com/', 'https://github.com.example.test/') }), null);
});

test('Goose link is a streamable_http extension link', () => {
  const u = new URL(gooseInstallHref(PRODUCTION_MCP_URL));
  assert.equal(u.protocol, 'goose:');
  assert.equal(u.searchParams.get('type'), 'streamable_http');
  assert.equal(u.searchParams.get('url'), PRODUCTION_MCP_URL);
});

test('terminal clients get one copyable command', () => {
  assert.equal(getInstallAction('claude_code', { mcpUrl: PRODUCTION_MCP_URL }).command, 'claude mcp add --transport http mcpemails https://mcpemails.com/api/mcp');
  assert.equal(getInstallAction('codex', { mcpUrl: PRODUCTION_MCP_URL }).command, 'codex mcp add mcpemails --url https://mcpemails.com/api/mcp');
  assert.equal(getInstallAction('qwen-code', { mcpUrl: PRODUCTION_MCP_URL }).command, 'qwen mcp add --transport http mcpemails https://mcpemails.com/api/mcp');
  assert.equal(getInstallAction('gemini_cli', { mcpUrl: PRODUCTION_MCP_URL }).command, 'gemini mcp add --transport http mcpemails https://mcpemails.com/api/mcp');
  assert.equal(getInstallAction('copilot-cli', { mcpUrl: PRODUCTION_MCP_URL }).command, 'copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp');
});

test('Grok Build, the Perplexity CLI and WorkBuddy Code: the command to copy is the one the steps name', () => {
  assert.equal(INSTALL_COMMANDS.grok(PRODUCTION_MCP_URL), 'grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp');
  assert.equal(INSTALL_COMMANDS.perplexity(PRODUCTION_MCP_URL), 'perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp');
  for (const slug of ['grok', 'perplexity', 'workbuddy']) {
    const client = getClient(slug);
    assert.match(client.fallbackGuide, /^https:\/\//, slug);
    for (const locale of client.locales) {
      const { fallback } = JSON.parse(readFileSync(new URL(`./content/${locale}/${slug}.json`, import.meta.url), 'utf8'));
      const command = client.fallbackCommand(PRODUCTION_MCP_URL);
      assert.ok(fallback.steps.some(({ p }) => p.includes(`<code>${command}</code>`)), `${locale}/${slug}: ${command}`);
    }
  }
});

test('Grok Bot: the link types the message the page shows, in the page\'s language', () => {
  const { locales } = getClient('grok-bot');
  for (const locale of ALL_LOCALES) {
    const a = getInstallAction('grok-bot', { locale, mcpUrl: PRODUCTION_MCP_URL });
    assert.equal(a.href.split('?')[0], 'https://cursor.com/grok-bot/link/v1/prompt', locale);
    const file = new URL(`./content/${locales.includes(locale) ? locale : 'en'}/grok-bot.json`, import.meta.url);
    const { prompt } = JSON.parse(readFileSync(file, 'utf8'));
    const typed = new URL(a.href).searchParams.get('text');
    assert.equal(typed, prompt.text.replaceAll('{url}', PRODUCTION_MCP_URL), locale);
    // Grok Bot takes up to 1,000 characters.
    assert.ok(typed.length <= 1000, locale);
    // The page behind the link has its button in English.
    assert.ok(a.after.includes('Open in Grok Bot'), locale);
  }
  assert.equal(getInstallAction('grok-bot', { mcpUrl: PRODUCTION_MCP_URL }).href,
    'https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp');
});

test('ChatGPT opens the listing with a prompt that does not name MCPEmails', () => {
  for (const locale of ALL_LOCALES) {
    const a = getInstallAction('chatgpt', { locale, mcpUrl: PRODUCTION_MCP_URL });
    assert.equal(a.kind, 'link');
    assert.ok(a.href.startsWith(`${CHATGPT_DIRECTORY_LISTING_URL}?install&prompt=`), locale);
    assert.equal(a.alt.href, CHATGPT_DIRECTORY_LISTING_URL);
    const prompt = new URL(a.href).searchParams.get('prompt');
    assert.ok(prompt.length > 5 && !/mcp/i.test(prompt), `${locale}: ${prompt}`);
    assert.ok(a.after.includes('Any Mailbox'), locale);
  }
});

test('ChatGPT off production: steps only, because the listing connects to production', () => {
  const a = getInstallAction('chatgpt', { mcpUrl: STAGING_MCP_URL });
  assert.equal(a.kind, 'steps');
  assert.equal(a.href, undefined);
  assert.equal(a.stepsKey, 'clients.chatgpt');
});

test('slugs from the dashboard, onboarding and /docs all resolve; unknown is null', () => {
  assert.equal(installSlug('claude_code'), 'claude-code');
  assert.equal(installSlug('gemini-cli'), 'gemini-cli');
  assert.equal(installSlug('cowork'), 'claude');
  assert.equal(getInstallAction('zed'), null);
  assert.equal(getInstallAction('curl'), null);
  assert.equal(getInstallAction(undefined), null);
});

test('labels and the Claude note exist in every locale, no em dashes, fall back to English', () => {
  for (const locale of ALL_LOCALES) {
    for (const slug of INSTALLABLE_CLIENTS) {
      const a = getInstallAction(slug, { locale });
      assert.ok(a.label && !JSON.stringify(a).includes('—'), `${locale} ${slug}`);
      assert.ok(!/undefined|\{url\}/.test(JSON.stringify(a)), `${locale} ${slug}`);
    }
    const note = getInstallAction('claude', { locale }).note;
    assert.ok(note && !note.includes('—') && !note.includes('<'), locale);
  }
  assert.notEqual(getInstallAction('claude', { locale: 'de' }).label, 'Add to Claude');
  assert.equal(getInstallAction('claude', { locale: 'sv-SE' }).label, 'Add to Claude');
  assert.equal(getInstallAction('claude', { locale: 'ko-KR' }).label, 'Claude에 추가');
  assert.equal(getInstallAction('claude', { locale: 'nb-NO' }).label, 'Legg til i Claude');
});

test('a custom mcpUrl (staging) flows into every action', () => {
  for (const locale of ALL_LOCALES) {
    for (const slug of INSTALLABLE_CLIENTS) {
      const a = getInstallAction(slug, { locale, mcpUrl: STAGING_MCP_URL });
      assert.ok(!decodeURIComponent(JSON.stringify(a)).includes(PRODUCTION_MCP_URL), `${locale} ${slug}`);
      if (a.kind === 'steps') { assert.equal(slug, 'chatgpt'); continue; }
      for (const target of targets(a)) assert.equal(target, STAGING_MCP_URL, `${locale} ${slug}`);
    }
  }
});

test('Kimi: kimi.com first for Chinese readers, kimi.ai first for everyone else', () => {
  for (const locale of ALL_LOCALES) {
    const a = getInstallAction('kimi', { locale });
    const hosts = [a.href, a.alt.href].map((h) => new URL(h).host);
    assert.deepEqual(hosts, locale === 'zh' ? ['www.kimi.com', 'www.kimi.ai'] : ['www.kimi.ai', 'www.kimi.com'], locale);
    assert.equal(new URL(a.href).searchParams.get('prefill_prompt'), a.copy[0].value, locale);
  }
  assert.equal(getInstallAction('kimi', { locale: 'zh', mcpUrl: PRODUCTION_MCP_URL }).copy[0].value,
    '请帮我创建插件，需求或来源是：https://mcpemails.com/api/mcp（远程 MCP 服务，Streamable HTTP，OAuth 登录，不需要 API Key）。插件名称用 MCPEmails，并登记到我的个人插件。');
});

test('TRAE: the China edition first for Chinese readers, documented link shape', () => {
  const scheme = (a) => [a.href, a.alt.href].map((h) => h.split(':')[0]);
  assert.deepEqual(scheme(getInstallAction('trae')), ['trae', 'trae-cn']);
  assert.deepEqual(scheme(getInstallAction('trae', { locale: 'zh-CN' })), ['trae-cn', 'trae']);
  assert.equal(getInstallAction('trae', { mcpUrl: PRODUCTION_MCP_URL }).href,
    'trae://trae.ai-ide/mcp-import?type=http&name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9');
  // Base64 with + or = must survive the query string.
  const odd = 'https://a.example/api/mcp?x=~~~>>>';
  assert.equal(decodeInstallTarget(getInstallAction('trae', { mcpUrl: odd })), odd);
});

test('Gemini app: the form link, with the URL to copy beside it', () => {
  const a = getInstallAction('gemini', { mcpUrl: PRODUCTION_MCP_URL });
  assert.equal(a.href, 'https://gemini.google.com/customize/connectors?mcp_url=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp');
  assert.deepEqual(a.copy.map((f) => f.value), [PRODUCTION_MCP_URL]);
});

test('Muse: the message is typed in on muse.ai, with the same text to copy beside it', () => {
  for (const locale of ['en', 'de', 'pt', 'ja', 'it', 'ko', 'fr', 'es', 'nb', 'zh']) {
    const a = getInstallAction('muse', { locale, mcpUrl: PRODUCTION_MCP_URL });
    const url = new URL(a.href);
    assert.equal(url.origin + url.pathname, 'https://muse.ai/', locale);
    assert.deepEqual([...url.searchParams.keys()], ['prompt'], locale);
    assert.deepEqual(a.copy.map((f) => f.value), [url.searchParams.get('prompt')], locale);
    assert.ok(a.after.length > 40, locale);
  }
});

test('copy actions: the values each app asks for', () => {
  const values = (slug, locale) => Object.fromEntries(getInstallAction(slug, { locale, mcpUrl: PRODUCTION_MCP_URL }).copy.map((f) => [f.key, f.value]));
  const server = (slug) => JSON.parse(values(slug).json).mcpServers.mcpemails;
  for (const slug of ['grok', 'perplexity']) assert.deepEqual(values(slug), { name: 'MCPEmails', url: PRODUCTION_MCP_URL });
  for (const slug of ['doubao', 'deepseek']) assert.deepEqual(values(slug), { name: 'mcpemails', url: PRODUCTION_MCP_URL });
  assert.deepEqual(server('workbuddy'), { type: 'streamableHttp', url: PRODUCTION_MCP_URL });
  assert.deepEqual(server('qwenwork'), { type: 'streamable-http', url: PRODUCTION_MCP_URL });
  assert.deepEqual(server('cherry-studio'), { type: 'streamableHttp', url: PRODUCTION_MCP_URL });
  assert.deepEqual(server('qwen'), { type: 'streamable-http', url: PRODUCTION_MCP_URL, headers: { Authorization: 'Bearer mcpe_YOUR_API_KEY' } });
  assert.match(values('workbuddy', 'zh').prompt, /^请帮我添加一个远程 MCP 连接器。名称：mcpemails。/);
  // Only a page that takes the values is opened.
  assert.equal(getInstallAction('grok').href, 'https://grok.com/connectors');
  assert.equal(getInstallAction('perplexity').href, 'https://www.perplexity.ai/plugins');
  for (const slug of ['workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'cherry-studio']) {
    const a = getInstallAction(slug);
    assert.equal(a.href, undefined, slug);
    assert.ok(a.desktop && a.phoneNote, slug);
  }
  assert.ok(!INSTALLABLE_CLIENTS.some((slug) => /workbuddy(-ai)?:\/\//.test(JSON.stringify(getInstallAction(slug)))));
});

test('decodeInstallTarget refuses copied values that name two servers or none', () => {
  const copy = (...values) => ({ kind: 'copy', copy: values.map((value) => ({ value })) });
  assert.equal(decodeInstallTarget(copy(MCP_URL, `地址：${MCP_URL}。类型`)), MCP_URL);
  assert.equal(decodeInstallTarget(copy(MCP_URL, STAGING_MCP_URL)), null);
  assert.equal(decodeInstallTarget(copy('mcpemails')), null);
});

test('the snippet on a page is the one its install action copies', () => {
  for (const c of CLIENTS) {
    const action = getInstallAction(c.slug);
    if (!c.config || action?.client !== c.slug) continue;
    const json = action.copy?.find((f) => f.key === 'json');
    if (json) assert.equal(c.config(MCP_URL), json.value, c.slug);
    if (action.kind === 'command' && c.configFile === 'terminal') assert.equal(c.config(MCP_URL), action.command, c.slug);
  }
});

test('names and order for Chinese readers', () => {
  assert.equal(localizedClient(getClient('doubao'), 'zh').name, '豆包工作');
  assert.equal(localizedClient(getClient('doubao'), 'en').name, 'Doubao');
  assert.equal(localizedClient(getClient('claude'), 'zh'), getClient('claude'));
  for (const [slug, name] of Object.entries(LOCAL_NAMES.zh)) {
    assert.equal(clientsForLocale('zh').find((c) => c.slug === slug).name, name);
    assert.ok(getInstallAction(slug, { locale: 'zh' }).label.includes(name), slug);
  }
  const zh = homeFirst(clientsForLocale('zh'), 'zh').map((c) => c.slug);
  assert.deepEqual(zh.slice(0, 9), ['kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'qwen-code', 'trae', 'cherry-studio']);
  assert.equal(zh.length, clientsForLocale('zh').length);
  assert.deepEqual(homeFirst(clientsForLocale('en'), 'en'), clientsForLocale('en'));
});

test('docs pages: an install action only where the page client really has one', () => {
  const kinds = Object.fromEntries(CLIENTS.map((c) => [c.slug, docsPageInstallAction(c.slug)?.kind ?? null]));
  assert.equal(kinds.claude, 'link');
  assert.equal(kinds.cowork, 'link');
  assert.equal(kinds.cursor, 'link');
  assert.equal(kinds.vscode, 'link');
  assert.equal(kinds['claude-code'], 'command');
  assert.equal(kinds.codex, 'command');
  assert.equal(kinds['gemini-cli'], 'command');
  // The Gemini app page gets the app's link, never the Gemini CLI command.
  assert.equal(kinds.gemini, 'link');
  assert.equal(kinds.chatgpt, MCP_URL === PRODUCTION_MCP_URL ? 'link' : null);
  for (const slug of ['kimi', 'trae', 'github-copilot', 'grok-bot', 'muse']) assert.equal(kinds[slug], 'link', slug);
  for (const slug of ['grok', 'perplexity', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'qwen', 'cherry-studio']) assert.equal(kinds[slug], 'copy', slug);
  for (const slug of ['qwen-code', 'copilot-cli']) assert.equal(kinds[slug], 'command', slug);
  // The personal Microsoft Copilot takes no custom server, so its page offers no button.
  for (const slug of ['cline', 'windsurf', 'zed', 'jetbrains', 'curl', 'copilot', 'copilot-studio']) assert.equal(kinds[slug], null, slug);
  for (const c of CLIENTS) {
    const action = docsPageInstallAction(c.slug);
    if (action) assert.equal(decodeInstallTarget(action), MCP_URL, c.slug);
  }
});

test('docs pages: every action client is an allowed analytics value, and every locale has the install copy', () => {
  const allowed = EVENT_SCHEMA.install_link_clicked.client;
  for (const c of CLIENTS) {
    const action = docsPageInstallAction(c.slug);
    if (action) assert.ok(allowed.includes(action.client), c.slug);
  }
  for (const locale of ['en', 'nb', 'es', 'fr', 'zh', 'de']) {
    const install = clientUi(locale).page.install;
    for (const k of ['after', 'command', 'copy', 'copied']) assert.ok(install?.[k], `${locale}.${k}`);
    assert.ok(install.after.includes('{client}'), locale);
    assert.ok(!/[\u2014<>]/.test(Object.values(install).join(' ')), locale);
  }
});

test('README install badges are the links this file builds, for the production URL', () => {
  const readme = readFileSync(new URL('../../../../../README.md', import.meta.url), 'utf8');
  for (const href of [claudeInstallHref(PRODUCTION_MCP_URL), cursorWebInstallHref(PRODUCTION_MCP_URL), vscodeWebInstallHref(PRODUCTION_MCP_URL), INSTALL_COMMANDS['claude-code'](PRODUCTION_MCP_URL)]) {
    assert.ok(readme.includes(href), href);
  }
  // The web forms carry the same server as the app links they redirect to.
  const cursorConfig = new URL(cursorWebInstallHref(PRODUCTION_MCP_URL)).searchParams.get('config');
  assert.equal(cursorInstallHref(PRODUCTION_MCP_URL).endsWith(`config=${cursorConfig}`), true);
  assert.equal(JSON.parse(new URL(vscodeWebInstallHref(PRODUCTION_MCP_URL)).searchParams.get('config')).url, PRODUCTION_MCP_URL);
});

test('manual Cursor configuration matches the install link, including on staging', () => {
  for (const mcpUrl of [PRODUCTION_MCP_URL, 'https://staging.example.test/api/mcp']) {
    const action = getInstallAction('cursor', { mcpUrl });
    assert.deepEqual(JSON.parse(action.config), { mcpServers: { mcpemails: { url: decodeInstallTarget(action) } } });
  }
});

test('desktop fallback and CLI sign-in notes preserve the steps in all languages', () => {
  const required = {
    cursor: ['~/.cursor/mcp.json', 'mcpServers', 'mcpemails'],
    vscode: ['F1', 'MCP: Add Server', 'HTTP', 'mcpemails'],
    goose: ['Add custom extension', 'Streamable HTTP'],
    claude_code: ['/mcp', 'mcpemails'],
    codex: ['codex mcp login mcpemails'],
    'copilot-cli': ['/mcp auth mcpemails'],
    'github-copilot': ['Visual Studio', 'Copilot Chat'],
    'grok-bot': ['Premium', 'Super', 'Ultra'],
  };
  for (const [client, tokens] of Object.entries(required)) {
    const notes = new Set();
    for (const locale of ['en', 'de', 'pt', 'ja', 'it', 'ko', 'fr', 'es', 'nb', 'zh']) {
      const { note } = getInstallAction(client, { locale });
      for (const token of tokens) assert.ok(note?.includes(token), `${locale} ${client}: ${token}`);
      notes.add(note);
    }
    assert.equal(notes.size, 10, client);
  }
});

test('setup keeps its own client list: gemini is the terminal tool, ChatGPT shows steps, Muse has its prompt', () => {
  assert.equal(setupInstallAction('gemini').kind, 'command');
  assert.equal(setupInstallAction('gemini').client, 'gemini-cli');
  assert.deepEqual(setupInstallAction('chatgpt'), { client: 'chatgpt', kind: 'steps', stepsKey: 'clients.chatgpt', label: setupInstallAction('chatgpt').label });
  assert.equal(setupInstallAction('muse'), null);
  for (const client of ['claude', 'cursor', 'vscode', 'claude_code']) assert.deepEqual(setupInstallAction(client, { locale: 'zh' }), getInstallAction(client, { locale: 'zh' }), client);
  for (const client of ['cline', 'zed', 'warp', 'curl', 'other']) assert.equal(setupInstallAction(client), null, client);
});
