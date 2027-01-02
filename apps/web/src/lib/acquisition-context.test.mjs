import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  LOCALES,
  SOURCES,
  UTM_CAMPAIGNS,
  UTM_MEDIA,
  acquisitionFromLocation,
  acquisitionFromParams,
  appendAcquisitionParams,
  connectorSourceFromAuthorize,
  displayLandingPath,
  isNewAccountSignup,
  landingFromPath,
  referralSourceFromLocation,
  safeLandingPath,
  sourceFromHost,
  sourceFromRefParams,
  sourceFromUtm,
} from './acquisition-context.mjs';

test('captures public landing, locale and coarse UTM buckets without raw query values', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/fr/blog/connect-claude-to-email?utm_source=google&utm_medium=cpc&utm_campaign=summer-launch-user-123'),
    new URL('https://www.google.com/search?q=private'),
  );
  assert.deepEqual(value, {
    source: 'google_ads', landing: 'blog', landingPath: '/blog/connect-claude-to-email',
    locale: 'fr', referrer: 'organic_google', utmSource: 'google_ads',
    utmMedium: 'paid_search', utmCampaign: 'launch',
  });
  assert.equal(JSON.stringify(value).includes('user-123'), false);
});

/* ------------------------------------------------------- Google Ads */

// An ad click carries google.com as its referrer, exactly like an organic
// result. Counting it as organic_google would flatter the SEO channel with
// paid traffic and leave the ad test with nothing to read.
test('an auto-tagged ad click is google_ads, and the click id is not kept', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/connect/fastmail?gclid=Cj0KCQjw-secret-click-id'),
    new URL('https://www.google.com/'),
  );
  assert.equal(value.source, 'google_ads');
  assert.equal(value.referrer, 'organic_google');
  assert.equal(value.utmSource, null);
  assert.equal(value.utmMedium, 'paid_search');
  assert.equal(value.landingPath, '/connect/fastmail');
  assert.equal(JSON.stringify(value).includes('secret'), false);
});

test('iOS click ids (gbraid, wbraid) count as ad clicks too', () => {
  for (const key of ['gbraid', 'wbraid']) {
    const value = acquisitionFromLocation(new URL(`https://mcpemails.com/?${key}=x`), new URL('https://www.google.com/'));
    assert.equal(value.source, 'google_ads', key);
  }
});

test('utm_source=google_ads is google_ads without a click id', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/blog/connect-claude-to-email?utm_source=google_ads&utm_medium=cpc&utm_campaign=claude'),
    null,
  );
  assert.equal(value.source, 'google_ads');
  assert.equal(value.utmSource, 'google_ads');
  assert.equal(value.utmMedium, 'paid_search');
});

test('an organic Google visit stays organic_google', () => {
  const value = acquisitionFromLocation(new URL('https://mcpemails.com/connect/yahoo'), new URL('https://www.google.com/'));
  assert.equal(value.source, 'organic_google');
  assert.equal(value.utmMedium, null);
  assert.equal(sourceFromUtm('google'), 'organic_google');
  assert.equal(sourceFromUtm('googleads'), 'google_ads');
  assert.equal(sourceFromUtm('adwords'), 'google_ads');
});

test('rejects auth, query and unknown route detail from landing path', () => {
  assert.equal(safeLandingPath('/signup/private-address'), '/other');
  assert.equal(safeLandingPath('/blog/a-safe-slug'), '/blog/a-safe-slug');
});

/* ---------------------------------------------------- landing page paths */

// Stored as `/other` until 2026-10-04, which hid whether the persona and
// comparison pages produce customers.
const NEW_LANDING_PATHS = [
  '/for/business', '/for/founders', '/best-email-mcp-servers', '/email-mcp-servers-compared',
  '/connect', '/about', '/changelog',
];
const ALREADY_KEPT_LANDING_PATHS = [
  '/', '/blog', '/blog/a-safe-slug', '/connect/fastmail', '/docs', '/docs/clients', '/docs/providers',
  '/pricing', '/security', '/self-hosting', '/native-connectors-vs-mcp',
];
// Look-alikes, app and auth routes, and anything carrying free text.
const REFUSED_LANDING_PATHS = [
  '/for', '/for/', '/for/business/extra', '/for/Business', '/for/../admin', '/for/business?plan=pro',
  '/for/business#pricing', '/for/busi ness', '/for/business%2Fextra', '/for/jane@example.com',
  '/for//business', '/forbusiness', '/x/for/business',
  '/best-email-mcp-servers/extra', '/Best-Email-MCP-Servers', '/best-email-mcp-servers?q=1',
  '/about/team', '/About', '/changelog/2026-10-03', '/connect/a/b',
  '/signup', '/login', '/dashboard', '/admin/growth', '/auth/callback', '/authorize', '/invite/abc',
  '/privacy', '/terms', '/status',
];

test('Gemini provider attribution survives signup validation and OAuth without merging with parent pages', async () => {
  const { providerSlugs } = await import('./connect/providers.mjs');
  const sql = new RegExp(landingPathPatterns(migration(LANDING_PATH_MIGRATION))[0]);
  assert.equal(displayLandingPath(null), null);
  for (const slug of providerSlugs()) {
    const parent = '/connect/' + slug;
    assert.equal(displayLandingPath(parent), parent, 'reserved Gemini reporting suffix conflicts with ' + parent);
    const landing = parent + '/gemini';
    const key = parent + '-gemini';
    const captured = acquisitionFromLocation(
      new URL('https://mcpemails.com/es' + landing + '/?q=secret'),
      new URL('https://www.google.com/'),
    );
    assert.equal(captured.source, 'organic_google');
    assert.equal(captured.landing, 'provider');
    assert.equal(captured.locale, 'es');
    assert.equal(captured.landingPath, key);
    assert.equal(displayLandingPath(key), landing);
    assert.ok(sql.test(key), key);
    assert.equal(safeLandingPath(key), key);
    const params = new URLSearchParams();
    appendAcquisitionParams(params, captured);
    assert.deepEqual(acquisitionFromParams(params), captured);
  }
  for (const path of ['/connect/a/gemini/more', '/connect/a/gemini?secret', '/connect/a/gemini-cli']) {
    assert.equal(safeLandingPath(path), '/other');
  }
});

test('a per-assistant guide counts toward its provider page', () => {
  assert.equal(safeLandingPath('/connect/yahoo/claude'), '/connect/yahoo');
  assert.equal(safeLandingPath('/de/connect/icloud/chatgpt/'), '/connect/icloud');
  assert.equal(safeLandingPath('/connect/yahoo/cursor'), '/other');
});

test('persona, comparison and hub pages keep their own landing path', () => {
  for (const path of NEW_LANDING_PATHS) {
    assert.equal(safeLandingPath(path), path, path);
  }
});

test('a locale prefix is stripped from the new landing paths, as for every other page', () => {
  for (const locale of ['nb', 'es', 'fr', 'zh', 'de']) {
    for (const path of NEW_LANDING_PATHS) {
      assert.equal(safeLandingPath(`/${locale}${path}`), path, `/${locale}${path}`);
      assert.equal(safeLandingPath(`/${locale}${path}/`), path, `/${locale}${path}/`);
    }
  }
  // `en` is the unprefixed locale, so /en/... is not one of our routes.
  assert.equal(safeLandingPath('/en/for/business'), '/other');
  // A locale appearing twice is not a locale prefix.
  assert.equal(safeLandingPath('/nb/nb/for/business'), '/other');
});

test('a trailing slash is dropped, never stored', () => {
  for (const path of NEW_LANDING_PATHS) {
    assert.equal(safeLandingPath(`${path}/`), path, `${path}/`);
  }
  assert.equal(safeLandingPath('/pricing/'), '/pricing');
  assert.equal(safeLandingPath('/for/business//'), '/other');
});

test('look-alikes, app routes and free text still collapse to /other', () => {
  for (const input of REFUSED_LANDING_PATHS) {
    assert.equal(safeLandingPath(input), '/other', input);
  }
});

test('paths that were already kept are unchanged', () => {
  for (const path of ALREADY_KEPT_LANDING_PATHS) {
    assert.equal(safeLandingPath(path), path, path);
  }
});

test('a real visit to a persona page is recorded with its path and no query detail', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/nb/for/business/?utm_source=linkedin&ref=jane@example.com#pricing'),
    new URL('https://www.linkedin.com/feed/'),
  );
  assert.equal(value.landingPath, '/for/business');
  assert.equal(value.locale, 'nb');
  assert.equal(value.source, 'linkedin');
  // The coarse category is deliberately left alone: these pages stay `other`
  // there, and the path column is what tells them apart.
  assert.equal(value.landing, 'other');
  assert.equal(landingFromPath('/best-email-mcp-servers'), 'other');
  assert.equal(JSON.stringify(value).includes('jane'), false);
});

test('the new paths survive the OAuth query round trip unchanged', () => {
  for (const path of NEW_LANDING_PATHS) {
    const params = new URLSearchParams();
    appendAcquisitionParams(params, { source: 'direct', landing: 'other', landingPath: path, locale: 'en', referrer: 'direct' });
    assert.equal(acquisitionFromParams(params).landingPath, path, path);
  }
  // A hand-edited callback URL cannot smuggle anything else in.
  const forged = new URLSearchParams({ acq: 'direct', landing_path: '/for/business/../../admin?x=1' });
  assert.equal(acquisitionFromParams(forged).landingPath, '/other');
});

test('query transport round trips only validated categories', () => {
  const params = new URLSearchParams();
  appendAcquisitionParams(params, {
    source: 'reddit', landing: 'home', landingPath: '/', locale: 'nb', referrer: 'reddit',
    utmSource: null, utmMedium: 'social', utmCampaign: 'community',
  });
  assert.deepEqual(acquisitionFromParams(params), {
    source: 'reddit', landing: 'home', landingPath: '/', locale: 'nb', referrer: 'reddit',
    utmSource: null, utmMedium: 'social', utmCampaign: 'community',
  });
});

test('only an account created by this exchange is treated as a signup', () => {
  const now = Date.parse('2026-08-31T12:00:00Z');
  // The account Supabase just created during this OAuth callback.
  assert.equal(isNewAccountSignup('2026-08-31T11:59:59Z', now), true);
  // A returning user who signed up before attribution shipped: their workspace
  // still has a NULL source, and stamping it now would record a false first touch.
  assert.equal(isNewAccountSignup('2026-06-24T09:00:00Z', now), false);
  // Clock skew in either direction stays inside the window.
  assert.equal(isNewAccountSignup('2026-08-31T12:00:30Z', now), true);
  assert.equal(isNewAccountSignup('2026-08-31T11:55:00Z', now), false);
  // Missing or unparseable timestamps must never count as a signup.
  assert.equal(isNewAccountSignup(null, now), false);
  assert.equal(isNewAccountSignup('not-a-date', now), false);
});

/* ------------------------------------------------------- referrer hosts */

test('every allowlisted directory, AI client and search engine gets its own bucket', () => {
  // The whole point of the 2026-09-15 widening: these all used to be `other`,
  // which is where the answer to "which listing sends buyers" was hiding.
  const expected = {
    'claude.ai': 'claude',
    'anthropic.com': 'claude',
    'chatgpt.com': 'chatgpt',
    'chat.openai.com': 'chatgpt',
    'openai.com': 'chatgpt',
    'perplexity.ai': 'perplexity',
    'lobehub.com': 'lobehub',
    'pulsemcp.com': 'pulsemcp',
    'mcpservers.org': 'mcpservers',
    'mcp.so': 'mcp_so',
    'freemcp.space': 'freemcp',
    'x.com': 'x_twitter',
    'twitter.com': 'x_twitter',
    't.co': 'x_twitter',
    'news.ycombinator.com': 'hacker_news',
    'linkedin.com': 'linkedin',
    'lnkd.in': 'linkedin',
    'bing.com': 'organic_bing',
    'duckduckgo.com': 'organic_duckduckgo',
    'google.com': 'organic_google',
    'reddit.com': 'reddit',
    'github.com': 'github',
    'smithery.ai': 'smithery',
    'glama.ai': 'glama',
    'cursor.com': 'cursor',
  };
  for (const [host, source] of Object.entries(expected)) {
    assert.equal(sourceFromHost(host), source, host);
    assert.equal(SOURCES.has(source), true, source);
  }
});

test('the Cursor listing lives on cursor.directory, not on cursor.com', () => {
  // Matching only cursor.com filed every referral from the listing as `other`.
  assert.equal(sourceFromHost('cursor.directory'), 'cursor');
  assert.equal(sourceFromHost('www.cursor.directory'), 'cursor');
});

test('host matching stays exact-or-subdomain, case-insensitive, trailing dot stripped', () => {
  assert.equal(sourceFromHost('WWW.LobeHub.COM'), 'lobehub');
  assert.equal(sourceFromHost('mcp.so.'), 'mcp_so');
  assert.equal(sourceFromHost('go.pulsemcp.com'), 'pulsemcp');
  // A lookalike that merely ends with the string must not match: only a real
  // subdomain (dot-prefixed) or the domain itself counts.
  assert.equal(sourceFromHost('notlobehub.com'), 'other');
  assert.equal(sourceFromHost('reddit.com.evil.example'), 'other');
});

test('an unknown host is still bucketed as other, never stored raw', () => {
  assert.equal(sourceFromHost('some-random-blog.example'), 'other');
  assert.equal(sourceFromHost('mail.internal.example.org'), 'other');
});

test('utm_source recognises the same names by substring', () => {
  assert.equal(sourceFromUtm('LobeHub'), 'lobehub');
  assert.equal(sourceFromUtm('mcp.so'), 'mcp_so');
  assert.equal(sourceFromUtm('mcpservers.org'), 'mcpservers');
  assert.equal(sourceFromUtm('freemcp.space'), 'freemcp');
  assert.equal(sourceFromUtm('anthropic'), 'claude');
  assert.equal(sourceFromUtm('openai-directory'), 'chatgpt');
  assert.equal(sourceFromUtm('cursor.directory'), 'cursor');
  assert.equal(sourceFromUtm('hackernews'), 'hacker_news');
  assert.equal(sourceFromUtm('twitter'), 'x_twitter');
  assert.equal(sourceFromUtm('lnkd.in'), 'linkedin');
  assert.equal(sourceFromUtm('duckduckgo'), 'organic_duckduckgo');
  // A bare `x` needle would match nearly every string, so X is only ever
  // recognised through twitter, x.com and t.co.
  assert.equal(sourceFromUtm('mailbox'), 'other');
  assert.equal(sourceFromUtm(''), null);
  assert.equal(sourceFromUtm(null), null);
});

/**
 * The regression that paid for this test: ChatGPT stamps
 * `utm_source=chatgpt.com` onto the links it surfaces, "chatgp{t.co}m"
 * contains the `t.co` needle, and `t.co` is tried first, so from 2026-09-15 to
 * 09-17 every ChatGPT signup was filed as X and `chatgpt` held zero rows. The
 * needles above are ordered so that none contains another, which is a check on
 * the LIST; these are the checks on the VALUE.
 */
test('a needle buried inside a longer word is not a match', () => {
  assert.equal(sourceFromUtm('chatgpt.com'), 'chatgpt');
  assert.equal(sourceFromUtm('mailbox.com'), 'other');
  assert.equal(sourceFromUtm('inbox.com'), 'other');
  assert.equal(sourceFromUtm('contact.com'), 'other');
  assert.equal(sourceFromUtm('linux.com'), 'other');
});

test('a name still matches where a label can start', () => {
  // Left-anchored, not whole-word: loose matching is the point of this table.
  assert.equal(sourceFromUtm('chatgptplugin'), 'chatgpt');
  assert.equal(sourceFromUtm('chat.openai.com'), 'chatgpt');
  assert.equal(sourceFromUtm('www.x.com'), 'x_twitter');
  assert.equal(sourceFromUtm('t.co/aBc123'), 'x_twitter');
  assert.equal(sourceFromUtm('twitter.com'), 'x_twitter');
  assert.equal(sourceFromUtm('news.ycombinator.com'), 'hacker_news');
});

/* ------------------------------------------------- directory listings */

// The exact utm_source values in docs/LISTINGS.md. Until 2026-10-19 npm and
// Docker recorded as `other`, the three GitHub lists as one `github`, and the
// Claude, ChatGPT and Cursor directories in the same bucket as a plain
// referral from that product.
const LISTING_UTM_SOURCES = {
  npm: 'npm',
  glama: 'glama',
  smithery: 'smithery',
  lobehub: 'lobehub',
  pulsemcp: 'pulsemcp',
  freemcp: 'freemcp',
  'mcp.so': 'mcp_so',
  mcpservers: 'mcpservers',
  github_punkpeye: 'github_punkpeye',
  github_tensorblock: 'github_tensorblock',
  docker: 'docker',
  github_bestof: 'github_bestof',
  claude_directory: 'claude_directory',
  chatgpt_directory: 'chatgpt_directory',
  cursor_directory: 'cursor_directory',
};

test('every directory listing link records its own source, medium and campaign', () => {
  const seen = new Set();
  for (const [utm, category] of Object.entries(LISTING_UTM_SOURCES)) {
    const value = acquisitionFromLocation(
      new URL(`https://mcpemails.com/docs/clients?utm_source=${encodeURIComponent(utm)}&utm_medium=directory&utm_campaign=listing`),
      null,
    );
    assert.equal(value.source, category, utm);
    assert.equal(value.utmSource, category, utm);
    assert.equal(value.utmMedium, 'directory', utm);
    assert.equal(value.utmCampaign, 'listing', utm);
    seen.add(category);
  }
  // Fifteen listings, fifteen buckets: no two share one.
  assert.equal(seen.size, Object.keys(LISTING_UTM_SOURCES).length);
  for (const bucket of ['other', 'github', 'claude', 'chatgpt', 'cursor', 'direct']) {
    assert.equal(seen.has(bucket), false, bucket);
  }
});

test('a directory source survives the OAuth query round trip', () => {
  for (const category of Object.values(LISTING_UTM_SOURCES)) {
    const params = new URLSearchParams();
    appendAcquisitionParams(params, {
      source: category, landing: 'docs', landingPath: '/docs/clients', locale: 'en', referrer: 'direct',
      utmSource: category, utmMedium: 'directory', utmCampaign: 'listing',
    });
    const back = acquisitionFromParams(params);
    assert.equal(back.source, category, category);
    assert.equal(back.utmSource, category, category);
    assert.equal(back.utmMedium, 'directory');
    assert.equal(back.utmCampaign, 'listing');
  }
});

test('plain product referrals and loose spellings keep their old buckets', () => {
  assert.equal(sourceFromUtm('github'), 'github');
  assert.equal(sourceFromUtm('claude'), 'claude');
  assert.equal(sourceFromUtm('chatgpt.com'), 'chatgpt');
  assert.equal(sourceFromUtm('cursor.directory'), 'cursor');
  assert.equal(sourceFromHost('github.com'), 'github');
  assert.equal(sourceFromHost('claude.ai'), 'claude');
  assert.equal(sourceFromHost('cursor.directory'), 'cursor');
  assert.equal(sourceFromUtm('npmjs.com'), 'npm');
  // Not a label start, so not npm.
  assert.equal(sourceFromUtm('snpm'), 'other');
});

/* -------------------------------- Chinese sites and the last assistants */

// Every host the 2026-12-26 additions name, with the subdomains people actually
// land on. All of them were `other` before, except cn.bing.com.
const HOSTS_ADDED = {
  // Search engines.
  'baidu.com': 'baidu', 'www.baidu.com': 'baidu', 'm.baidu.com': 'baidu', 'tieba.baidu.com': 'baidu',
  'sogou.com': 'sogou', 'www.sogou.com': 'sogou', 'm.sogou.com': 'sogou', 'weixin.sogou.com': 'sogou',
  'so.com': 'so360', 'www.so.com': 'so360', 'm.so.com': 'so360',
  'sm.cn': 'shenma', 'm.sm.cn': 'shenma', 'quark.sm.cn': 'shenma', 'quark.cn': 'shenma', 'www.quark.cn': 'shenma',
  'toutiao.com': 'toutiao', 'www.toutiao.com': 'toutiao', 'm.toutiao.com': 'toutiao', 'so.toutiao.com': 'toutiao',
  'cn.bing.com': 'organic_bing',
  // Communities.
  'zhihu.com': 'zhihu', 'www.zhihu.com': 'zhihu', 'zhuanlan.zhihu.com': 'zhihu', 'link.zhihu.com': 'zhihu',
  'csdn.net': 'csdn', 'www.csdn.net': 'csdn', 'blog.csdn.net': 'csdn', 'link.csdn.net': 'csdn',
  'juejin.cn': 'juejin', 'www.juejin.cn': 'juejin', 'link.juejin.cn': 'juejin',
  'xiaohongshu.com': 'xiaohongshu', 'www.xiaohongshu.com': 'xiaohongshu', 'm.xiaohongshu.com': 'xiaohongshu',
  'rednote.com': 'xiaohongshu', 'www.rednote.com': 'xiaohongshu',
  'weixin.qq.com': 'wechat', 'mp.weixin.qq.com': 'wechat', 'weixin110.qq.com': 'wechat', 'wx.qq.com': 'wechat',
  'wechat.com': 'wechat', 'www.wechat.com': 'wechat', 'web.wechat.com': 'wechat',
  'bilibili.com': 'bilibili', 'www.bilibili.com': 'bilibili', 'm.bilibili.com': 'bilibili',
  'space.bilibili.com': 'bilibili', 'www.bilibili.tv': 'bilibili',
  'v2ex.com': 'v2ex', 'www.v2ex.com': 'v2ex',
  // Chinese AI apps.
  'doubao.com': 'doubao', 'www.doubao.com': 'doubao',
  'kimi.com': 'kimi', 'www.kimi.com': 'kimi', 'kimi.ai': 'kimi', 'www.kimi.ai': 'kimi', 'kimi.moonshot.cn': 'kimi',
  'deepseek.com': 'deepseek', 'www.deepseek.com': 'deepseek', 'chat.deepseek.com': 'deepseek',
  'qwen.ai': 'qwen', 'chat.qwen.ai': 'qwen', 'qianwen.com': 'qwen', 'www.qianwen.com': 'qwen',
  'tongyi.com': 'qwen', 'www.tongyi.com': 'qwen', 'tongyi.aliyun.com': 'qwen',
  'yuanbao.tencent.com': 'yuanbao',
  'yiyan.baidu.com': 'wenxin', 'chat.baidu.com': 'wenxin', 'wenxin.baidu.com': 'wenxin', 'ernie.baidu.com': 'wenxin',
  // Assistants outside China: three new names, and hosts of two old ones.
  'meta.ai': 'meta_ai', 'www.meta.ai': 'meta_ai',
  'muse.ai': 'muse', 'www.muse.ai': 'muse', 'agent.meta.ai': 'muse',
  'grok.com': 'grok', 'www.grok.com': 'grok',
  'copilot.com': 'copilot', 'www.copilot.com': 'copilot',
  'claude.com': 'claude', 'www.claude.com': 'claude',
  // Directories.
  'modelscope.cn': 'modelscope', 'www.modelscope.cn': 'modelscope', 'modelscope.ai': 'modelscope',
  'clawhub.ai': 'clawhub', 'www.clawhub.ai': 'clawhub',
  'mcpmarket.cn': 'cn_directory', 'www.aibase.com': 'cn_directory', 'mcp.aibase.cn': 'cn_directory',
  'www.aicpb.com': 'cn_directory', 'ai-bot.cn': 'cn_directory', 'watcha.cn': 'cn_directory',
  'w2solo.com': 'cn_directory', 'www.oschina.net': 'cn_directory', 'hellogithub.com': 'cn_directory',
};

const LABELS_ADDED = [
  'baidu', 'sogou', 'so360', 'shenma', 'toutiao',
  'zhihu', 'csdn', 'juejin', 'xiaohongshu', 'wechat', 'bilibili', 'v2ex',
  'doubao', 'kimi', 'deepseek', 'qwen', 'yuanbao', 'wenxin',
  'meta_ai', 'muse', 'grok',
  'modelscope', 'clawhub', 'cn_directory',
];

test('Chinese search engines, communities and AI apps each get their own label', () => {
  for (const [host, label] of Object.entries(HOSTS_ADDED)) {
    assert.equal(sourceFromHost(host), label, host);
    assert.equal(sourceFromHost(`${host.toUpperCase()}.`), label, `${host} in capitals with a trailing dot`);
    assert.equal(SOURCES.has(label), true, label);
  }
  const reached = new Set(Object.values(HOSTS_ADDED));
  for (const label of LABELS_ADDED) assert.equal(reached.has(label), true, `no host gives ${label}`);
});

test('every assistant we know by name has a label', () => {
  for (const [host, label] of Object.entries({
    'chatgpt.com': 'chatgpt', 'gemini.google.com': 'gemini', 'www.meta.ai': 'meta_ai', 'muse.ai': 'muse',
    'claude.ai': 'claude', 'grok.com': 'grok', 'copilot.microsoft.com': 'copilot', 'www.perplexity.ai': 'perplexity',
  })) assert.equal(sourceFromHost(host), label, host);
});

test('a specific host beats the general one it sits under', () => {
  for (const [specific, label, general, generalLabel] of [
    ['yiyan.baidu.com', 'wenxin', 'www.baidu.com', 'baidu'],
    ['chat.baidu.com', 'wenxin', 'm.baidu.com', 'baidu'],
    ['wenxin.baidu.com', 'wenxin', 'baidu.com', 'baidu'],
    ['agent.meta.ai', 'muse', 'www.meta.ai', 'meta_ai'],
    ['gemini.google.com', 'gemini', 'www.google.com', 'organic_google'],
    // Only one product of the company is a channel; the company site is not.
    ['yuanbao.tencent.com', 'yuanbao', 'cloud.tencent.com', 'other'],
    ['tongyi.aliyun.com', 'qwen', 'www.aliyun.com', 'other'],
    ['kimi.moonshot.cn', 'kimi', 'platform.moonshot.cn', 'other'],
    ['mp.weixin.qq.com', 'wechat', 'www.qq.com', 'other'],
  ]) {
    assert.equal(sourceFromHost(specific), label, specific);
    assert.equal(sourceFromHost(general), generalLabel, general);
  }
});

test('QQ Mail and other Tencent sites are not WeChat', () => {
  // All of qq.com is Tencent, only a few hosts of it are WeChat. The `wx` in
  // wx.mail.qq.com is no exception: that is QQ Mail.
  for (const host of ['mail.qq.com', 'wx.mail.qq.com', 'exmail.qq.com', 'qq.com', 'im.qq.com', 'tencent.com']) {
    assert.equal(sourceFromHost(host), 'other', host);
  }
});

test('look-alikes of the new hosts stay other', () => {
  for (const host of [
    'baidu.com.evil.example', 'yiyan.baidu.com.evil.example', 'www.zhihu.com.evil.example', 'mp.weixin.qq.com.evil.example',
    'notbaidu.com', 'fakezhihu.com', 'mydoubao.com', 'evil-kimi.com', 'notdeepseek.com', 'xqwen.ai',
    // Real sites whose names merely end the same way.
    'espresso.com', 'gsm.cn', 'ngrok.com', 'dashboard.ngrok.com', 'beta-meta.ai',
    // The right name on somebody else's domain.
    'baidu.example', 'kimi.example', 'deepseek.ai', 'grok.example',
    'mcpmarket.com', 'myclawhub.ai', 'notmodelscope.cn',
  ]) {
    assert.equal(sourceFromHost(host), 'other', host);
  }
});

test('utm_source takes each new label and its common spellings', () => {
  const spellings = {
    baidu: ['Baidu', 'baidu.com', 'baidu_sem'],
    sogou: ['sogou.com', 'weixin.sogou.com'],
    so360: ['360', 'so.com', 'www.so.com', '360so', '360search', '360_search', '360-sem', 'so.360.cn', 'www.360.cn'],
    shenma: ['sm.cn', 'm.sm.cn', 'quark', 'quark.cn'],
    toutiao: ['toutiao.com', 'jinritoutiao', 'so.toutiao.com'],
    zhihu: ['Zhihu', 'zhihu.com', 'zhuanlan.zhihu.com'],
    csdn: ['CSDN', 'csdn.net', 'blog.csdn.net'],
    juejin: ['juejin.cn', 'juejin.im'],
    xiaohongshu: ['xhs', 'XHS', 'xiaohongshu.com', 'rednote', 'rednote.com'],
    wechat: ['weixin', 'WeChat', 'mp.weixin.qq.com', 'wechat_article', 'wx.qq.com'],
    bilibili: ['bilibili.com', 'www.bilibili.com'],
    v2ex: ['V2EX', 'v2ex.com'],
    doubao: ['doubao.com', 'www.doubao.com'],
    kimi: ['Kimi', 'kimi.com', 'kimi.ai', 'kimi.moonshot.cn', 'kimi-chat'],
    deepseek: ['DeepSeek', 'chat.deepseek.com'],
    qwen: ['chat.qwen.ai', 'qwen3', 'qianwen', 'tongyi', 'tongyi.aliyun.com'],
    yuanbao: ['yuanbao.tencent.com'],
    wenxin: ['yiyan', 'yiyan.baidu.com', 'chat.baidu.com', 'wenxin.baidu.com', 'wenxinyiyan', 'ernie.baidu.com'],
    meta_ai: ['meta.ai', 'www.meta.ai', 'meta-ai', 'MetaAI'],
    muse: ['muse.ai', 'Muse', 'agent.meta.ai'],
    grok: ['grok.com', 'Grok'],
    modelscope: ['ModelScope', 'modelscope.cn', 'www.modelscope.cn'],
    clawhub: ['ClawHub', 'clawhub.ai'],
    cn_directory: ['aicpb', 'aibase', 'mcpmarket.cn', 'ai-bot', 'watcha', 'w2solo', 'oschina', 'HelloGitHub', 'awesome-tools-ysg'],
  };
  assert.deepEqual(Object.keys(spellings).sort(), [...LABELS_ADDED].sort());
  for (const [label, values] of Object.entries(spellings)) {
    for (const value of [label, ...values]) assert.equal(sourceFromUtm(value), label, value);
  }
});

test('a tag that is the name of the host gives the same label as the host', () => {
  // The way ChatGPT tags its links: utm_source=chatgpt.com.
  for (const [host, label] of Object.entries(HOSTS_ADDED)) assert.equal(sourceFromUtm(host), label, host);
});

test('short and everyday names count only as a whole name', () => {
  for (const value of [
    '360dialog', '360learning', 'so.company', 'espresso.com', 'quarkus', 'kimiko', 'museum', 'musescore',
    'grokking', 'ngrok', 'ngrok.com', 'gsm.cn', 'aibasement', 'ai-bots', 'mcpmarket.com',
    // Meta's ads, not its assistant.
    'meta', 'meta_ads', 'meta-ads',
  ]) {
    assert.equal(sourceFromUtm(value), 'other', value);
    // ?ref= is free text, often somebody's name, and must not become a channel.
    assert.equal(sourceFromRefParams(new URLSearchParams({ ref: value })), null, value);
  }
});

test('360 further into a value is an id or another product, not 360 Search', () => {
  // The last two are Google's ad products.
  for (const value of ['item-360', 'order_12-360-7', 'crm 360', '1.360', 'display_video_360', 'search_ads_360']) {
    assert.equal(sourceFromUtm(value), 'other', value);
    // As a ?ref= it is ignored, so the site the visitor came from still counts.
    const url = new URL('https://mcpemails.com/');
    url.searchParams.set('ref', value);
    assert.equal(acquisitionFromLocation(url, new URL('https://www.google.com/')).source, 'organic_google', value);
  }
});

test('a visit from a Chinese site is recorded by label only, never by its URL', () => {
  const fromSearch = acquisitionFromLocation(
    new URL('https://mcpemails.com/zh/docs/clients'),
    new URL('https://www.baidu.com/link?url=private-click-id&wd=private-query'),
  );
  assert.equal(fromSearch.source, 'baidu');
  assert.equal(fromSearch.referrer, 'baidu');
  assert.equal(fromSearch.locale, 'zh');
  assert.equal(fromSearch.landing, 'docs');
  assert.equal(JSON.stringify(fromSearch).includes('private'), false);

  const tagged = acquisitionFromLocation(
    new URL('https://mcpemails.com/zh?utm_source=weixin&utm_medium=social&utm_campaign=content'),
    new URL('https://mail.qq.com/'),
  );
  assert.equal(tagged.source, 'wechat');
  assert.equal(tagged.utmSource, 'wechat');
  assert.equal(tagged.referrer, 'other');
});

test('every label survives the OAuth query round trip in all three columns', () => {
  // Google and GitHub signups carry the labels through this, and a value the
  // reader does not know would come back as `direct`.
  for (const label of SOURCES) {
    const params = new URLSearchParams();
    appendAcquisitionParams(params, {
      source: label, referrer: label, utmSource: label, landing: 'home', landingPath: '/', locale: 'zh',
    });
    const back = acquisitionFromParams(params);
    assert.deepEqual([back.source, back.referrer, back.utmSource], [label, label, label]);
  }
});

/**
 * The host and tag tables as they stood before the 2026-12-26 additions, entry
 * by entry. New entries are only ever added around these: a label that moves
 * breaks every comparison with an earlier month.
 */
const HOSTS_BEFORE = {
  'gemini.google.com': 'gemini', 'google.com': 'organic_google', 'www.google.com': 'organic_google',
  'com.google.android.googlequicksearchbox': 'organic_google', 'www.google.no': 'organic_google',
  'www.google.com.hk': 'organic_google', 'bing.com': 'organic_bing', 'www.bing.com': 'organic_bing',
  'duckduckgo.com': 'organic_duckduckgo', 'reddit.com': 'reddit', 'news.ycombinator.com': 'hacker_news',
  'x.com': 'x_twitter', 'twitter.com': 'x_twitter', 't.co': 'x_twitter',
  'linkedin.com': 'linkedin', 'lnkd.in': 'linkedin', 'github.com': 'github',
  'claude.ai': 'claude', 'anthropic.com': 'claude',
  'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'openai.com': 'chatgpt',
  'perplexity.ai': 'perplexity', 'copilot.microsoft.com': 'copilot',
  'smithery.ai': 'smithery', 'glama.ai': 'glama', 'cursor.com': 'cursor', 'cursor.directory': 'cursor',
  'lobehub.com': 'lobehub', 'pulsemcp.com': 'pulsemcp', 'mcpservers.org': 'mcpservers', 'mcp.so': 'mcp_so',
  'freemcp.space': 'freemcp',
};
const UTMS_BEFORE = {
  google_ads: 'google_ads', googleads: 'google_ads', adwords: 'google_ads', google: 'organic_google',
  bing: 'organic_bing', duckduckgo: 'organic_duckduckgo', reddit: 'reddit',
  ycombinator: 'hacker_news', hacker_news: 'hacker_news', hackernews: 'hacker_news',
  twitter: 'x_twitter', 'x.com': 'x_twitter', 't.co': 'x_twitter', linkedin: 'linkedin', lnkd: 'linkedin',
  github_punkpeye: 'github_punkpeye', github_tensorblock: 'github_tensorblock', github_bestof: 'github_bestof',
  github: 'github', claude_directory: 'claude_directory', claude: 'claude', anthropic: 'claude',
  chatgpt_directory: 'chatgpt_directory', chatgpt: 'chatgpt', 'chatgpt.com': 'chatgpt', openai: 'chatgpt',
  perplexity: 'perplexity', smithery: 'smithery', glama: 'glama',
  cursor_directory: 'cursor_directory', cursor: 'cursor', lobehub: 'lobehub', pulsemcp: 'pulsemcp',
  mcpservers: 'mcpservers', 'mcp.so': 'mcp_so', freemcp: 'freemcp', npm: 'npm', mcp_registry: 'mcp_registry',
  docker: 'docker', gemini: 'gemini', copilot: 'copilot',
};

test('every label from before the additions still maps as before', () => {
  for (const [host, label] of Object.entries(HOSTS_BEFORE)) assert.equal(sourceFromHost(host), label, host);
  for (const [utm, label] of Object.entries(UTMS_BEFORE)) assert.equal(sourceFromUtm(utm), label, utm);
  // An old name next to a new one: the old one still decides.
  assert.equal(sourceFromUtm('google_baidu'), 'organic_google');
  assert.equal(sourceFromUtm('github-weixin'), 'github');
  assert.equal(sourceFromUtm('x.com/i/grok'), 'x_twitter');

  // The two tables leave no old label out. The rest come from no host or tag:
  // an absent referrer, an authorize request, a referral link, an unknown site.
  const elsewhere = [
    'direct', 'other', 'referral',
    'connector_claude', 'connector_chatgpt', 'connector_cursor', 'connector_vscode', 'connector_other',
  ];
  const before = new Set([...Object.values(HOSTS_BEFORE), ...Object.values(UTMS_BEFORE), ...elsewhere]);
  assert.equal(before.size, 39);
  assert.deepEqual([...before, ...LABELS_ADDED].sort(), [...SOURCES].sort());
});

/* --------------------------------------------------------- SQL/JS drift */

/**
 * The allowlist exists twice: here, and in the migration that pins the three
 * CHECK constraints and the signup trigger. Postgres cannot import the JS set
 * and the browser cannot query the constraint, so the only thing standing
 * between the two copies is this test. A name added on one side and not the
 * other is not a soft failure: the CHECK rejects the signup write, or the
 * trigger silently NULLs the value, which is how 168 signups lost their
 * attribution in August with nothing in CI noticing.
 */
test('the SQL allowlists and the JS SOURCES set hold exactly the same members', () => {
  const sql = readFileSync(
    fileURLToPath(new URL('../../../../supabase/migrations/20261226214512_acquisition_sources_china.sql', import.meta.url)),
    'utf8',
  );

  // Every `IN ( ... )` list in the newest allowlist migration that mentions
  // 'direct' is an acquisition-source allowlist: three CHECK constraints plus
  // the trigger's three guards. Whatever is quoted counts as a member: a
  // pattern of letters and underscores would skip so360 and v2ex.
  const lists = [...sql.matchAll(/IN \(([^)]*)\)/g)]
    .map((match) => match[1].match(/'([^']+)'/g)?.map((quoted) => quoted.slice(1, -1)) ?? [])
    .filter((members) => members.includes('direct'));

  assert.ok(lists.length >= 6, `expected at least 6 allowlists in the migration, found ${lists.length}`);
  for (const members of lists) {
    assert.deepEqual([...members].sort(), [...SOURCES].sort());
  }
});

/* ------------------------------------------------ landing paths, SQL/JS */

const LANDING_PATH_MIGRATION = '20261005113000_attribute_business_landing_pages.sql';
const PREVIOUS_TRIGGER_MIGRATION = '20260929190000_acquisition_source_google_ads.sql';

function migration(name) {
  return readFileSync(fileURLToPath(new URL(`../../../../supabase/migrations/${name}`, import.meta.url)), 'utf8');
}

/** Every landing-path pattern in a migration, comment lines excluded. */
function landingPathPatterns(sql) {
  const code = sql.split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  return [...code.matchAll(/'(\^\/\(\|other\|[^']*\$)'/g)].map((match) => match[1]);
}

test('the CHECK constraint and the signup trigger pin one and the same landing-path pattern', () => {
  const patterns = landingPathPatterns(migration(LANDING_PATH_MIGRATION));
  // One in the CHECK constraint, one in handle_new_user(). If they differ, a
  // path passes one and is rejected or NULLed by the other.
  assert.equal(patterns.length, 2);
  assert.equal(patterns[0], patterns[1]);
});

test('the database accepts every landing path the JS emits, and nothing the JS refuses', () => {
  // The pattern uses only syntax that means the same in POSIX and JS regex.
  const sqlPattern = new RegExp(landingPathPatterns(migration(LANDING_PATH_MIGRATION))[0]);

  for (const path of [...NEW_LANDING_PATHS, ...ALREADY_KEPT_LANDING_PATHS, '/other']) {
    assert.equal(safeLandingPath(path), path, path);
    assert.equal(sqlPattern.test(path), true, `database rejects ${path}`);
  }
  // What the JS collapses to /other must not be storable by another route
  // either: the trigger reads signup metadata the browser controls.
  for (const input of REFUSED_LANDING_PATHS) {
    assert.equal(sqlPattern.test(input), false, `database accepts ${input}`);
  }
});

/**
 * The trap this repo has already fallen into once: handle_new_user() can only
 * be changed by replacing its whole body, and a body retyped from a stale copy
 * silently dropped attribution for 168 signups. The new migration must be the
 * previous newest definition with the landing-path line changed and nothing
 * else.
 */
test('the redefined signup trigger differs from the previous one in the landing-path line only', () => {
  const body = (sql) => sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()')).split('\n');
  const before = body(migration(PREVIOUS_TRIGGER_MIGRATION));
  const after = body(migration(LANDING_PATH_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.equal(changed.length, 1);
  assert.match(before[changed[0]], /^ {2}IF v_landing_path !~ /);
  assert.match(after[changed[0]], /^ {2}IF v_landing_path !~ .* THEN v_landing_path := NULL; END IF;$/);
});
/* ------------------------------------------- directory listings, SQL/JS */

const DIRECTORY_MIGRATION = '20261019130000_directory_listing_attribution.sql';

function inLists(sql, marker) {
  return [...sql.matchAll(/IN \(([^)]*)\)/g)]
    .map((match) => match[1].match(/'([^']+)'/g)?.map((quoted) => quoted.slice(1, -1)) ?? [])
    .filter((members) => members.includes(marker));
}

test('the SQL utm_medium and utm_campaign allowlists match the JS sets', () => {
  const sql = migration(DIRECTORY_MIGRATION);
  const media = inLists(sql, 'paid_search');
  const campaigns = inLists(sql, 'newsletter');
  // One CHECK constraint and one trigger guard each.
  assert.equal(media.length, 2);
  assert.equal(campaigns.length, 2);
  for (const members of media) assert.deepEqual([...members].sort(), [...UTM_MEDIA].sort());
  for (const members of campaigns) assert.deepEqual([...members].sort(), [...UTM_CAMPAIGNS].sort());
});

test('the directory migration changes only the five allowlist lines of the signup trigger', () => {
  const body = (sql) => sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()')).split('\n');
  const before = body(migration(LANDING_PATH_MIGRATION));
  const after = body(migration(DIRECTORY_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_source', 'v_referrer', 'v_utm_source', 'v_utm_medium', 'v_utm_campaign'],
  );
});

/* ---------------------------------------------------- locales, SQL/JS */

const LOCALE_MIGRATION = '20261020130000_acquisition_locale_de.sql';

// The pt and ja locale migration (2026-11-03), kept for its trigger-diff test
// below, like the de one above.
const LOCALE_PT_JA_MIGRATION = '20261103150000_acquisition_locale_pt_ja.sql';

// The it locale migration (2026-11-30), kept for its trigger-diff test below.
const LOCALE_IT_MIGRATION = '20261130120000_acquisition_locale_it.sql';

// The newest locale migration (ko, 2026-12-02). This one pins the live list.
const LOCALE_KO_MIGRATION = '20261202190000_acquisition_locale_ko.sql';

test('the SQL locale allowlists match the JS LOCALES set', () => {
  const lists = inLists(migration(LOCALE_KO_MIGRATION), 'nb');
  // One CHECK constraint and one trigger guard.
  assert.equal(lists.length, 2);
  for (const members of lists) assert.deepEqual([...members].sort(), [...LOCALES].sort());
});

test('the locale migration changes only the locale line of the signup trigger', () => {
  const body = (sql) => sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()')).split('\n');
  const before = body(migration(DIRECTORY_MIGRATION));
  const after = body(migration(LOCALE_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_locale'],
  );
});

/* ------------------------------------------- connector sources, SQL/JS */

const CONNECTOR_MIGRATION = '20261022180000_acquisition_connector_sources.sql';

test('the connector migration changes only the three source allowlist lines of the signup trigger', () => {
  const body = (sql) => sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()')).split('\n');
  const before = body(migration(LOCALE_MIGRATION));
  const after = body(migration(CONNECTOR_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_source', 'v_referrer', 'v_utm_source'],
  );
});

test('the connector migration only re-pins constraints and the trigger, and changes no row', () => {
  const code = migration(CONNECTOR_MIGRATION).split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.equal(/\b(UPDATE|DELETE|INSERT INTO public\.workspaces)\b/.test(code.slice(0, code.indexOf('CREATE OR REPLACE'))), false);
  assert.equal(inLists(migration(CONNECTOR_MIGRATION), 'direct').length, 6);
});

/* ---------------------------------------------- referral source, SQL/JS */

const REFERRAL_MIGRATION = '20261025090000_referrals.sql';

test('the referral migration changes only the three source allowlist lines of the signup trigger', () => {
  // The trigger body only, up to its closing $$: the referral migration has
  // more after it (section 8, mcp_tools_call_gate).
  const body = (sql) => {
    const from = sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    return sql.slice(from, sql.indexOf('\n$$;', from) + 4).split('\n');
  };
  const before = body(migration(CONNECTOR_MIGRATION));
  const after = body(migration(REFERRAL_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_source', 'v_referrer', 'v_utm_source'],
  );
  for (const index of changed) {
    assert.equal(after[index], before[index].replace("'connector_other', 'other')", "'connector_other', 'referral', 'other')"));
  }
});

test('the referral migration pins the source list in exactly three CHECKs and three trigger guards', () => {
  assert.equal(inLists(migration(REFERRAL_MIGRATION), 'direct').length, 6);
  for (const members of inLists(migration(REFERRAL_MIGRATION), 'direct')) assert.ok(members.includes('referral'));
});

test('the pt/ja locale migration copies the referral trigger and changes only its locale line', () => {
  // The trigger body only, up to its closing $$ (the referral migration has
  // more after it).
  const body = (sql) => {
    const from = sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    return sql.slice(from, sql.indexOf('\n$$;', from) + 4).split('\n');
  };
  const before = body(migration(REFERRAL_MIGRATION));
  const after = body(migration(LOCALE_PT_JA_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_locale'],
  );
  for (const index of changed) {
    assert.equal(after[index], before[index].replace("'zh', 'de')", "'zh', 'de', 'pt', 'ja')"));
  }
});

test('the pt/ja locale migration only re-pins the locale CHECK and the trigger, and changes no row', () => {
  const code = migration(LOCALE_PT_JA_MIGRATION).split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.equal(/\b(UPDATE|DELETE|INSERT INTO public\.workspaces)\b/.test(code.slice(0, code.indexOf('CREATE OR REPLACE'))), false);
  // The trigger's source guards are untouched copies of the referral ones.
  assert.equal(inLists(migration(LOCALE_PT_JA_MIGRATION), 'direct').length, 3);
});

test('the it locale migration copies the pt/ja trigger and changes only its locale line', () => {
  const body = (sql) => {
    const from = sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    return sql.slice(from, sql.indexOf('\n$$;', from) + 4).split('\n');
  };
  const before = body(migration(LOCALE_PT_JA_MIGRATION));
  const after = body(migration(LOCALE_IT_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_locale'],
  );
  for (const index of changed) {
    assert.equal(after[index], before[index].replace("'pt', 'ja')", "'pt', 'ja', 'it')"));
  }
});

test('the it locale migration only re-pins the locale CHECK and the trigger, and changes no row', () => {
  const code = migration(LOCALE_IT_MIGRATION).split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.equal(/\b(UPDATE|DELETE|INSERT INTO public\.workspaces)\b/.test(code.slice(0, code.indexOf('CREATE OR REPLACE'))), false);
  assert.equal(inLists(migration(LOCALE_IT_MIGRATION), 'direct').length, 3);
});

test('the ko locale migration copies the it trigger and changes only its locale line', () => {
  const body = (sql) => {
    const from = sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    return sql.slice(from, sql.indexOf('\n$$;', from) + 4).split('\n');
  };
  const before = body(migration(LOCALE_IT_MIGRATION));
  const after = body(migration(LOCALE_KO_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_locale'],
  );
  for (const index of changed) {
    assert.equal(after[index], before[index].replace("'ja', 'it')", "'ja', 'it', 'ko')"));
  }
});

test('the ko locale migration only re-pins the locale CHECK and the trigger, and changes no row', () => {
  const code = migration(LOCALE_KO_MIGRATION).split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.equal(/\b(UPDATE|DELETE|INSERT INTO public\.workspaces)\b/.test(code.slice(0, code.indexOf('CREATE OR REPLACE'))), false);
  assert.equal(inLists(migration(LOCALE_KO_MIGRATION), 'direct').length, 3);
});

/* ------------------------------------ Chinese and AI sources, SQL/JS */

const CHINA_MIGRATION = '20261226214512_acquisition_sources_china.sql';

test('the China sources migration copies the ko trigger and changes only its three source lines', () => {
  const body = (sql) => {
    const from = sql.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    return sql.slice(from, sql.indexOf('\n$$;', from) + 4).split('\n');
  };
  const before = body(migration(LOCALE_KO_MIGRATION));
  const after = body(migration(CHINA_MIGRATION));

  assert.equal(after.length, before.length);
  const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
  assert.deepEqual(
    changed.map((index) => before[index].match(/^ {2}IF (v_[a-z_]+) NOT IN /)?.[1]),
    ['v_source', 'v_referrer', 'v_utm_source'],
  );
  const added = LABELS_ADDED.map((label) => `'${label}'`).join(', ');
  for (const index of changed) {
    assert.equal(after[index], before[index].replace("'referral', 'other')", `'referral', ${added}, 'other')`));
  }
});

test('the China sources migration re-pins three CHECKs and the trigger in one transaction, and changes no row', () => {
  const sql = migration(CHINA_MIGRATION);
  const code = sql.split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.equal(/\b(UPDATE|DELETE|INSERT INTO public\.workspaces)\b/.test(code.slice(0, code.indexOf('CREATE OR REPLACE'))), false);
  assert.equal(inLists(sql, 'direct').length, 6);
  // Every CHECK it drops it adds back under the same name.
  const names = (pattern) => [...code.matchAll(pattern)].map((match) => match[1]).sort();
  assert.deepEqual(names(/DROP CONSTRAINT IF EXISTS (\w+)/g), names(/ADD CONSTRAINT (\w+)/g));
  assert.equal(names(/ADD CONSTRAINT (\w+)/g).length, 3);
  // All or nothing, and it gives up instead of queueing on the live table.
  assert.match(code.trim(), /^BEGIN;\nSET LOCAL lock_timeout = '3s';/);
  assert.match(code.trim(), /\nCOMMIT;$/);
});

test('acq=referral on the landing URL files the visit as a referral', () => {
  const url = new URL('https://mcpemails.com/?acq=referral');
  assert.equal(referralSourceFromLocation(url), 'referral');
  assert.equal(acquisitionFromLocation(url, new URL('https://www.google.com/')).source, 'referral');
  // The referrer is still recorded as the channel the link was opened from.
  assert.equal(acquisitionFromLocation(url, new URL('https://www.reddit.com/')).referrer, 'reddit');
  // It survives the hop to signup and back through the OAuth callback params.
  const params = new URLSearchParams();
  appendAcquisitionParams(params, acquisitionFromLocation(url));
  assert.equal(acquisitionFromParams(params).source, 'referral');
});

test('no other acq value on a landing URL is trusted', () => {
  for (const value of ['claude', 'google_ads', 'Referral', 'referral ', 'x']) {
    const url = new URL(`https://mcpemails.com/?acq=${encodeURIComponent(value)}`);
    assert.equal(referralSourceFromLocation(url), null, value);
    assert.equal(acquisitionFromLocation(url).source, 'direct', value);
  }
});

/* ------------------------------------------------- connector installs */

/** The URL /authorize sends a logged-out user to, as in app/authorize/page.js. */
function loginFor(params, page = '/login') {
  const returnTo = `/authorize?${new URLSearchParams(params).toString()}`;
  return new URL(`https://mcpemails.com${page}?redirect=${encodeURIComponent(returnTo)}`);
}

test('a connector install is named after the client, not filed as direct', () => {
  const cases = [
    // CIMD clients: the client_id is a URL on the vendor's own host.
    [{ client_id: 'https://vscode.dev/oauth/client-metadata.json', redirect_uri: 'http://127.0.0.1:33418/' }, 'connector_vscode'],
    [{ client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }, 'connector_claude'],
    [{ client_id: 'https://chatgpt.com/oauth/client.json', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' }, 'connector_chatgpt'],
    // Dynamically registered clients: the redirect_uri says where the code goes.
    [{ client_id: 'dyn_abc', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }, 'connector_claude'],
    [{ client_id: 'dyn_abc', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' }, 'connector_chatgpt'],
    [{ client_id: 'dyn_abc', redirect_uri: 'cursor://anysphere.cursor-mcp/oauth/callback' }, 'connector_cursor'],
    [{ client_id: 'dyn_abc', redirect_uri: 'https://www.cursor.com/oauth/callback' }, 'connector_cursor'],
    [{ client_id: 'dyn_abc', redirect_uri: 'vscode://vscode.github-authentication/did-authenticate' }, 'connector_vscode'],
    [{ client_id: 'dyn_abc', redirect_uri: 'http://127.0.0.1:60864/callback' }, 'connector_other'],
    [{ client_id: 'dyn_abc' }, 'connector_other'],
    // Seeded rows: the id is ours.
    [{ client_id: 'claude-desktop', redirect_uri: 'claude://oauth/callback' }, 'connector_claude'],
    [{ client_id: 'claude-code', redirect_uri: 'http://localhost:54545/callback' }, 'connector_claude'],
    [{ client_id: 'cursor-v1' }, 'connector_cursor'],
    [{ client_id: 'n8n-self-hosted' }, 'connector_other'],
  ];
  for (const [params, expected] of cases) {
    assert.equal(connectorSourceFromAuthorize(loginFor(params)), expected, JSON.stringify(params));
    const value = acquisitionFromLocation(loginFor(params));
    assert.equal(value.source, expected);
    assert.equal(SOURCES.has(expected), true, expected);
    // Everything else is what it always was: an auth page is not a landing.
    assert.equal(value.landing, 'other');
    assert.equal(value.landingPath, '/other');
    assert.equal(value.referrer, 'direct');
    assert.equal(value.utmSource, null);
  }
});

test('a connector install that starts on /signup counts too, and nothing from the URL is kept', () => {
  const url = loginFor({ client_id: 'dyn_secret123', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', state: 'state-xyz' }, '/signup');
  const value = acquisitionFromLocation(url);
  assert.equal(value.source, 'connector_claude');
  const stored = JSON.stringify(value);
  for (const fragment of ['secret123', 'state-xyz', 'auth_callback', 'claude.ai']) {
    assert.equal(stored.includes(fragment), false, fragment);
  }
});

test('a vendor host is matched exactly, never by suffix or by a look-alike scheme', () => {
  for (const redirect_uri of [
    'https://claude.ai.evil.example/cb',
    'https://evilclaude.ai/cb',
    'https://notchatgpt.com/cb',
    'http://claude.ai/cb',
    'x-safari-https://claude.ai/cb',
    'vscodex://cb',
  ]) {
    assert.equal(connectorSourceFromAuthorize(loginFor({ client_id: 'dyn_abc', redirect_uri })), 'connector_other', redirect_uri);
  }
  // A CIMD client_id on an unknown host falls through to its redirect_uri.
  assert.equal(
    connectorSourceFromAuthorize(loginFor({ client_id: 'https://example.org/client.json', redirect_uri: 'cursor://cb' })),
    'connector_cursor',
  );
});

test('only /login or /signup returning to our own /authorize is a connector install', () => {
  const plain = new URL('https://mcpemails.com/login');
  assert.equal(connectorSourceFromAuthorize(plain), null);
  assert.equal(acquisitionFromLocation(plain).source, 'direct');
  for (const redirect of ['/dashboard', '//evil.example/authorize?client_id=x', 'https://evil.example/authorize?client_id=x', '/authorize']) {
    const url = new URL(`https://mcpemails.com/login?redirect=${encodeURIComponent(redirect)}`);
    assert.equal(connectorSourceFromAuthorize(url), null, redirect);
  }
  // Any other page carrying the same redirect is not one either.
  const blog = new URL(loginFor({ client_id: 'cursor-v1' }).href.replace('/login', '/blog'));
  assert.equal(connectorSourceFromAuthorize(blog), null);
});

test('a connector install wins over a referrer, a tagged link wins over both', () => {
  const url = loginFor({ client_id: 'dyn_abc', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' });
  const withReferrer = acquisitionFromLocation(url, new URL('https://claude.ai/'));
  assert.equal(withReferrer.source, 'connector_claude');
  assert.equal(withReferrer.referrer, 'claude');

  url.searchParams.set('utm_source', 'smithery');
  assert.equal(acquisitionFromLocation(url).source, 'smithery');
});

test('a connector source survives the OAuth query round trip', () => {
  for (const source of ['connector_claude', 'connector_chatgpt', 'connector_cursor', 'connector_vscode', 'connector_other', 'gemini', 'copilot']) {
    const params = new URLSearchParams();
    appendAcquisitionParams(params, { source, landing: 'other', landingPath: '/other' });
    assert.equal(acquisitionFromParams(params).source, source);
  }
});

/* ------------------------------------------------- misfiled referrers */

test('Gemini and Copilot get their own bucket, and Gemini is checked before google.com', () => {
  assert.equal(sourceFromHost('gemini.google.com'), 'gemini');
  assert.equal(sourceFromHost('copilot.microsoft.com'), 'copilot');
  assert.equal(sourceFromHost('www.google.com'), 'organic_google');
  assert.equal(sourceFromHost('microsoft.com'), 'other');
  assert.equal(
    acquisitionFromLocation(new URL('https://mcpemails.com/'), new URL('https://gemini.google.com/app/abc')).source,
    'gemini',
  );
  assert.equal(sourceFromUtm('gemini'), 'gemini');
  assert.equal(sourceFromUtm('copilot.microsoft.com'), 'copilot');
});

test('the Android Google app counts as organic Google', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/connect/gmail'),
    new URL('android-app://com.google.android.googlequicksearchbox/https/www.google.com'),
  );
  assert.equal(value.source, 'organic_google');
  assert.equal(value.referrer, 'organic_google');
});

test("Google's country domains count as organic Google", () => {
  for (const host of ['google.de', 'www.google.no', 'www.google.co.uk', 'google.com.au', 'www.google.fr', 'www.google.co.jp']) {
    assert.equal(sourceFromHost(host), 'organic_google', host);
  }
  for (const host of ['notgoogle.de', 'google.de.evil.example', 'google.example', 'googleusercontent.com']) {
    assert.equal(sourceFromHost(host), 'other', host);
  }
});

/* ------------------------------------------------------ ref and source */

test('?ref= and ?source= name a known channel when utm_source is absent', () => {
  const cases = [
    ['https://mcpemails.com/?ref=mcpservers', 'mcpservers'],
    ['https://mcpemails.com/?ref=producthunt', 'direct'],
    ['https://mcpemails.com/?source=smithery', 'smithery'],
    ['https://mcpemails.com/?ref=github_punkpeye', 'github_punkpeye'],
    ['https://mcpemails.com/?ref=nav', 'direct'],
    ['https://mcpemails.com/?ref=jane&source=glama', 'glama'],
    ['https://mcpemails.com/?ref=glama&utm_source=reddit', 'reddit'],
  ];
  for (const [href, expected] of cases) {
    assert.equal(acquisitionFromLocation(new URL(href)).source, expected, href);
  }
  // ref is not a utm_source, so the utm column stays empty.
  assert.equal(acquisitionFromLocation(new URL('https://mcpemails.com/?ref=glama')).utmSource, null);
  assert.equal(sourceFromRefParams(new URLSearchParams('ref=someone')), null);
});

test('a tagged ref beats the referrer it came with', () => {
  const value = acquisitionFromLocation(
    new URL('https://mcpemails.com/?ref=github_bestof'),
    new URL('https://github.com/some/list'),
  );
  assert.equal(value.source, 'github_bestof');
  assert.equal(value.referrer, 'github');
});
