import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authorizeSignupContext,
  CHIP_CLIENTS,
  CHIP_CLIENT_LABELS,
  CHIP_LOCAL_LABELS,
  PRIMARY_CHIP_CLIENTS,
  chipClientFromAcquisition,
  chipClientFromHandshakeName,
  chipClientFromUrl,
  chipClientLabel,
  chipClientOrder,
  clientSub,
  guidePath,
  inferOnboardingClient,
  normalizeChipClient,
  startsWithAppList,
} from './clients.mjs';
import { setupAction } from './setup-action.mjs';
import { ONBOARDING_CLIENTS } from './state.ts';
import { ALL_CLIENTS } from '../clients/clients.mjs';
import { LOCAL_NAMES } from '../clients/install-links.mjs';
import { CLIENT_INTENT_PARAM, clientIntentShape, withClientIntent, withConnectIntent } from '../connect/intent-carry.mjs';

test('the chip offers the assistants first, then coding tools; every id has a label', () => {
  assert.deepEqual([...PRIMARY_CHIP_CLIENTS], [
    'claude', 'chatgpt', 'gemini', 'muse', 'grok', 'perplexity', 'claude_code', 'cursor', 'vscode', 'codex',
  ]);
  for (const id of CHIP_CLIENTS) assert.equal(typeof CHIP_CLIENT_LABELS[id], 'string', id);
  assert.equal(new Set(CHIP_CLIENTS).size, CHIP_CLIENTS.length);
  assert.deepEqual(Object.keys(CHIP_CLIENT_LABELS).sort(), [...CHIP_CLIENTS].sort());
  assert.equal(chipClientLabel('gemini'), 'Gemini');
  assert.equal(chipClientLabel('gemini_cli'), 'Gemini CLI');
  assert.equal(chipClientLabel('vscode'), 'VS Code');
  assert.equal(chipClientLabel('nonsense'), 'Claude');
  assert.equal(normalizeChipClient('unknown'), null);
  assert.equal(normalizeChipClient({}), null);
});

test('every chip id is one the server accepts', () => {
  for (const id of CHIP_CLIENTS) assert.ok(ONBOARDING_CLIENTS.includes(id), `${id} is missing from ONBOARDING_CLIENTS`);
});

test('Chinese readers see the Chinese names, everyone else the international ones', () => {
  assert.deepEqual(CHIP_LOCAL_LABELS, LOCAL_NAMES);
  assert.equal(chipClientLabel('doubao', 'zh'), '豆包工作');
  assert.equal(chipClientLabel('qwenwork', 'zh-CN'), '千问办公');
  assert.equal(chipClientLabel('doubao', 'de'), 'Doubao');
  assert.equal(chipClientLabel('claude', 'zh'), 'Claude');
});

test('the line under the name: common words in Chinese, product names untouched', () => {
  assert.equal(clientSub('Desktop · Web', 'zh'), '桌面版 · 网页版');
  assert.equal(clientSub('Web · Kimi Work', 'zh-CN'), '网页版 · Kimi Work');
  assert.equal(clientSub('claude.ai · Desktop', 'zh'), 'claude.ai · 桌面版');
  assert.equal(clientSub('settings.json', 'zh'), 'settings.json');
  assert.equal(clientSub('Desktop · Web', 'de'), 'Desktop · Web');
  assert.equal(clientSub('Desktop', undefined), 'Desktop');
});

test('which apps come first, by country and language', () => {
  const chinese = ['kimi', 'workbuddy', 'doubao', 'deepseek', 'qwenwork', 'trae'];
  const readers = [{}, undefined, { locale: 'nb', country: 'NO' }, { locale: 'zh', country: 'SG' }, { locale: 'zh' }, { locale: 'zh', country: 'CN' }, { locale: 'en', country: 'cn' }, { locale: 3, country: {} }];
  for (const reader of readers) {
    const { primary, more } = chipClientOrder(reader);
    assert.deepEqual([...primary, ...more].sort(), [...CHIP_CLIENTS].sort(), JSON.stringify(reader));
  }
  assert.deepEqual(chipClientOrder({ locale: 'nb', country: 'NO' }).primary, [...PRIMARY_CHIP_CLIENTS]);
  assert.equal(chipClientOrder({ locale: 'en' }).more.at(-1), 'other');
  // Signed up from mainland China: the language does not matter.
  for (const locale of ['zh', 'en']) {
    const { primary, more } = chipClientOrder({ locale, country: 'CN' });
    assert.deepEqual(primary, [...chinese, 'other']);
    assert.ok(more.indexOf('claude') > more.indexOf('cursor') && more.indexOf('chatgpt') > more.indexOf('cursor'));
  }
  // Any other Chinese reader: Claude and ChatGPT first, then the same apps.
  assert.deepEqual(chipClientOrder({ locale: 'zh', country: 'TW' }).primary, ['claude', 'chatgpt', ...chinese]);
  assert.deepEqual(chipClientOrder({ locale: 'zh' }).primary, ['claude', 'chatgpt', ...chinese]);
});

test('with nothing known, a signup from mainland China starts on Other app with the list open', () => {
  assert.deepEqual(inferOnboardingClient({ country: 'CN' }), { client: 'other', source: 'default' });
  assert.deepEqual(inferOnboardingClient({ country: 'CN', acquisitionSource: 'baidu' }), { client: 'other', source: 'default' });
  assert.deepEqual(inferOnboardingClient({ country: 'TW' }), { client: 'claude', source: 'default' });
  // Anything we do know still wins.
  assert.deepEqual(inferOnboardingClient({ country: 'CN', acquisitionSource: 'kimi' }), { client: 'kimi', source: 'acquisition' });
  assert.deepEqual(inferOnboardingClient({ country: 'CN', stored: 'claude' }), { client: 'claude', source: 'stored' });
  assert.equal(startsWithAppList('other', 'CN'), true);
  assert.equal(startsWithAppList('other', 'NO'), false);
  assert.equal(startsWithAppList('kimi', 'CN'), false);
  assert.equal(startsWithAppList('other', null), false);
});

test('guide links match the /docs registry, in the reader\'s language when that page exists', () => {
  const registry = new Map(ALL_CLIENTS.map((c) => [c.slug, c]));
  for (const id of CHIP_CLIENTS) {
    const own = registry.get(id.replace(/_/g, '-'));
    const path = guidePath(id);
    if (!path) {
      assert.equal(own, undefined, `/docs/${own?.slug} exists: add it to GUIDES in clients.mjs`);
      continue;
    }
    const slug = path.replace('/docs/', '');
    const page = registry.get(slug);
    assert.ok(page, `${id} links to /docs/${slug}, which does not exist`);
    if (own) assert.equal(slug, own.slug, id);
    for (const locale of ['nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko']) {
      assert.equal(guidePath(id, locale), page.locales.includes(locale) ? `/${locale}/docs/${slug}` : path, `${id} in ${locale}`);
    }
  }
  assert.equal(guidePath('gemini'), '/docs/gemini');
  assert.equal(guidePath('gemini_cli', 'zh'), '/zh/docs/gemini-cli');
  assert.equal(guidePath('other'), null);
  assert.equal(guidePath('unknown'), null);
});

test('OpenClaw is set up with two commands in one paste, Hermes with one that also signs in', () => {
  const mcpUrl = 'https://staging.example.org/api/mcp';
  const commands = (client) => {
    const action = setupAction(client, { mcpUrl });
    assert.equal(action.kind, 'command', client);
    return action.command.split('\n');
  };
  assert.deepEqual(commands('openclaw'), [
    `openclaw mcp add mcpemails --url ${mcpUrl} --transport streamable-http --auth oauth`,
    'openclaw mcp login mcpemails',
  ]);
  assert.deepEqual(commands('hermes'), [`hermes mcp add mcpemails --url ${mcpUrl} --auth oauth`]);
});

test('inference order: param, stored, OAuth client, acquisition, referrer, Claude', () => {
  const all = {
    param: 'cursor',
    stored: 'chatgpt',
    oauthRedirectUri: 'https://claude.ai/api/mcp/auth_callback',
    acquisitionSource: 'connector_chatgpt',
    referrer: 'https://chatgpt.com/',
  };
  assert.deepEqual(inferOnboardingClient(all), { client: 'cursor', source: 'param' });
  assert.deepEqual(inferOnboardingClient({ ...all, param: 'bogus' }), { client: 'chatgpt', source: 'stored' });
  assert.deepEqual(inferOnboardingClient({ ...all, param: null, stored: 'unknown' }), { client: 'claude', source: 'oauth' });
  assert.deepEqual(inferOnboardingClient({ acquisitionSource: 'connector_chatgpt' }), { client: 'chatgpt', source: 'acquisition' });
  assert.deepEqual(inferOnboardingClient({ acquisitionSource: 'organic_google', acquisitionReferrer: 'claude' }), { client: 'claude', source: 'acquisition' });
  assert.deepEqual(inferOnboardingClient({ referrer: 'https://chatgpt.com/c/123' }), { client: 'chatgpt', source: 'referrer' });
  assert.deepEqual(inferOnboardingClient({}), { client: 'claude', source: 'default' });
  assert.deepEqual(inferOnboardingClient(), { client: 'claude', source: 'default' });
});

test('Muse signup intent, OAuth callback, and handshakes keep the same chip', () => {
  assert.deepEqual(inferOnboardingClient({ param: 'muse' }), { client: 'muse', source: 'param' });
  const callback = 'https://agent.meta.ai/api/hatch/oauth/callback';
  assert.deepEqual(authorizeSignupContext('/authorize?redirect_uri=' + encodeURIComponent(callback)), { app: 'Muse' });
  assert.equal(chipClientFromUrl('https://agent.meta.ai.example.org/'), null);
  assert.equal(chipClientFromHandshakeName('tbh'), 'muse');
  assert.equal(chipClientFromHandshakeName('Muse Code'), 'muse');
  assert.equal(chipClientFromHandshakeName('museum'), null);
});

test('URL mapping covers web hosts and IDE schemes, and refuses lookalikes', () => {
  assert.equal(chipClientFromUrl('https://claude.ai/api/mcp/auth_callback'), 'claude');
  assert.equal(chipClientFromUrl('https://chatgpt.com/connector_platform_oauth_redirect'), 'chatgpt');
  assert.equal(chipClientFromUrl('cursor://anysphere.cursor-retrieval/oauth/callback'), 'cursor');
  assert.equal(chipClientFromUrl('vscode://vscode.github-authentication/did-authenticate'), 'vscode');
  assert.equal(chipClientFromUrl('claude.ai'), 'claude');
  assert.equal(chipClientFromUrl('https://notclaude.ai/'), null);
  assert.equal(chipClientFromUrl('https://claude.ai.evil.example/'), null);
  assert.equal(chipClientFromUrl('http://127.0.0.1:33418/callback'), null);
  assert.equal(chipClientFromUrl('https://grok.com/connectors/callback'), 'grok');
  assert.equal(chipClientFromUrl('https://www.kimi.com/mcp-oauth-callback'), 'kimi');
  assert.equal(chipClientFromUrl('https://www.kimi.ai/mcp-oauth-callback'), 'kimi');
  assert.equal(chipClientFromUrl('https://www.perplexity.ai/rest/connections/oauth_callback'), 'perplexity');
  assert.equal(chipClientFromUrl('https://oauth-redirect.googleusercontent.com/r/x'), 'gemini');
  assert.equal(chipClientFromUrl('https://evil.googleusercontent.com/r/x'), null);
  assert.equal(chipClientFromUrl('workbuddy://workbuddy/mcp/custom-mcp%3Amcpemails/oauth/callback'), 'workbuddy');
  assert.equal(chipClientFromUrl('workbuddy-ai://workbuddy/mcp/x/oauth/callback'), 'workbuddy');
  assert.equal(chipClientFromUrl('trae-cn://trae.ai-ide/oauth'), 'trae');
  assert.equal(chipClientFromUrl('grokbot://mcp/oauth/callback'), 'grok_bot');
  assert.equal(chipClientFromUrl('https://github.com/copilot/desktop/client-metadata.json'), 'github_copilot');
  assert.equal(chipClientFromUrl('https://github.com/copilotkit/repo'), null);
  assert.equal(chipClientFromUrl('https://github.com/someone/repo'), null);
  assert.equal(chipClientFromUrl('https://grok.com.example.org/'), null);
  assert.equal(chipClientFromUrl('https://notkimi.com/'), null);
  assert.equal(chipClientFromUrl('constructor:x'), null);
  assert.equal(chipClientFromUrl(''), null);
  assert.equal(chipClientFromUrl(null), null);
});

test('handshake names map to chip ids, Claude Code before Claude', () => {
  assert.equal(chipClientFromHandshakeName('claude-code'), 'claude_code');
  assert.equal(chipClientFromHandshakeName('Claude Code'), 'claude_code');
  assert.equal(chipClientFromHandshakeName('claude-ai'), 'claude');
  assert.equal(chipClientFromHandshakeName('openai-mcp'), 'chatgpt');
  assert.equal(chipClientFromHandshakeName('cursor-vscode'), 'cursor');
  assert.equal(chipClientFromHandshakeName('Visual Studio Code'), 'vscode');
  assert.equal(chipClientFromHandshakeName('mcp-inspector'), null);
  assert.equal(chipClientFromHandshakeName(undefined), null);
});

test('handshake names of the newer apps, each before the family it belongs to', () => {
  for (const [name, id] of [
    ['openai-mcp (Codex)', 'codex'],
    ['Codex', 'codex'],
    ['openai-mcp (ChatGPT)', 'chatgpt'],
    ['codex-mcp-client', null],
    ['connectors-manager', 'grok'],
    ['Grok', 'grok'],
    ['Grok Bot', 'grok_bot'],
    ['Perplexity', 'perplexity'],
    ['Kimi', 'kimi'],
    ['kimi-code (mcpemails)', 'kimi'],
    ['WorkBuddy Connector', 'workbuddy'],
    ['CodeBuddy', 'workbuddy'],
    ['Doubao MCP Client', 'doubao'],
    ['DoubaoWork MCP Client', 'doubao'],
    ['QwenWork', 'qwenwork'],
    ['Qwen Code MCP Client', 'qwen_code'],
    ['qwen-code', 'qwen_code'],
    ['Qwen', 'qwen'],
    ['DeepSeek Harness', 'deepseek'],
    ['TRAE', 'trae'],
    ['Trae CN', 'trae'],
    ['traefik', null],
    ['Cherry Studio', 'cherry_studio'],
    ['openclaw', 'openclaw'],
    ['hermes', 'hermes'],
    ['copilot-cli', 'github_copilot'],
    ['github/autopilot', 'github_copilot'],
    ['Microsoft Copilot Studio', 'copilot'],
    ['Visual Studio Code', 'vscode'],
    ['gemini-cli-mcp-client', 'gemini_cli'],
    ['Gemini', 'gemini'],
  ]) assert.equal(chipClientFromHandshakeName(name), id, name);
});

test('acquisition values map only from the closed list', () => {
  for (const id of ['gemini', 'grok', 'perplexity', 'muse', 'kimi', 'doubao', 'deepseek', 'qwen']) assert.equal(chipClientFromAcquisition(id), id);
  // Assistants that cannot add a server, and Chinese search engines.
  for (const value of ['yuanbao', 'wenxin', 'meta_ai', 'baidu', 'wechat']) assert.equal(chipClientFromAcquisition(value), null, value);
  assert.equal(chipClientFromAcquisition('claude_directory'), 'claude');
  assert.equal(chipClientFromAcquisition('copilot'), 'vscode');
  assert.equal(chipClientFromAcquisition('reddit'), null);
  assert.equal(chipClientFromAcquisition(3), null);
});

test('?client= is carried like ?provider=, shape-checked only', () => {
  assert.equal(CLIENT_INTENT_PARAM, 'client');
  assert.equal(clientIntentShape('claude_code'), 'claude_code');
  assert.equal(clientIntentShape('Claude'), null);
  assert.equal(clientIntentShape('x'), null);
  assert.equal(clientIntentShape('a'.repeat(30)), null);
  assert.equal(clientIntentShape('//evil'), null);
  assert.equal(withClientIntent('/dashboard?firstrun=1', 'chatgpt'), '/dashboard?firstrun=1&client=chatgpt');
  assert.equal(withClientIntent('/dashboard?firstrun=1', null), '/dashboard?firstrun=1');
  assert.equal(withClientIntent('/dashboard?firstrun=1', '<script>'), '/dashboard?firstrun=1');
  assert.equal(
    withClientIntent(withConnectIntent('/dashboard?firstrun=1', 'gmail'), 'claude'),
    '/dashboard?firstrun=1&provider=gmail&client=claude',
  );
});

test('the signup page names the AI app that sent the visitor from /authorize', () => {
  const claude = '/authorize?client_id=' + encodeURIComponent('https://claude.ai/oauth/mcp-oauth-client-metadata') + '&redirect_uri=' + encodeURIComponent('https://claude.ai/api/mcp/auth_callback');
  assert.deepEqual(authorizeSignupContext(claude), { app: 'Claude' });
  const chatgpt = '/authorize?client_id=' + encodeURIComponent('https://chatgpt.com/oauth/abc/client.json') + '&redirect_uri=' + encodeURIComponent('https://chatgpt.com/connector/oauth/abc');
  assert.deepEqual(authorizeSignupContext(chatgpt), { app: 'ChatGPT' });
  assert.deepEqual(authorizeSignupContext('/authorize?client_id=dyn_123&redirect_uri=' + encodeURIComponent('https://example.org/cb')), { app: null });
  assert.equal(authorizeSignupContext('/dashboard'), null);
  assert.equal(authorizeSignupContext(null), null);
});
