// ---------------------------------------------------------------------------
// Links inside blog post bodies.
//
// Run with: npm run test:blog-links
//
// Renders posts the way app/[locale]/blog/[slug]/page.js does (hrefFor =
// localizeHref from links.mjs) and pins:
//
//   - the guide posts link the provider pages that own the provider queries,
//     in every locale, with the locale prefix;
//   - the posts that earn search clicks are linked from the rest of the blog
//     (2026-10-19: two incoming links for the best-converting post, none from
//     other posts for the IMAP connector guide).
//
// That every link resolves in its locale is links.test.mjs's job.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      try {
        return await next(specifier, context);
      } catch (err) {
        if (!/^\\.\\.?\\//.test(specifier)) throw err;
        if (err?.code === 'ERR_MODULE_NOT_FOUND') return next(specifier + '.js', context);
        if (err?.code === 'ERR_UNSUPPORTED_DIR_IMPORT') return next(specifier + '/index.js', context);
        throw err;
      }
    }
  `)}`,
);

const { getAllPosts, getLocalizedPost, getPost, getPostLocales } = await import('./posts.js');
const { renderMarkdown } = await import('./markdown.js');
const { localizeHref } = await import('./links.mjs');

const LOCALES = ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'];
const postLocales = (slug) => {
  const p = getPost(slug);
  return p ? getPostLocales(p) : [];
};

/** Internal hrefs (path only, no hash/query) of one post rendered in one locale. */
function internalHrefs(slug, locale) {
  const post = getLocalizedPost(slug, locale);
  const { html } = renderMarkdown(post.content, {
    hrefFor: (href) => localizeHref(href, locale, { postLocales }),
  });
  return [...html.matchAll(/<a href="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((h) => h.startsWith('/'))
    .map((h) => h.replace(/[?#].*$/, '').replace(/\/$/, '') || '/');
}

const GUIDE_LINKS = {
  'connect-claude-to-email': [
    '/connect/gmail', '/connect/google-workspace', '/connect/icloud', '/connect/fastmail',
    '/connect/outlook', '/connect/office365', '/connect/yahoo', '/connect/zoho',
    '/connect/yandex', '/connect/imap', '/connect', '/docs/claude',
  ],
  'claude-imap-connector': [
    '/connect', '/connect/icloud', '/connect/yahoo', '/connect/zoho', '/connect/yandex',
    '/connect/fastmail', '/connect/imap',
  ],
};

for (const [slug, targets] of Object.entries(GUIDE_LINKS)) {
  for (const locale of LOCALES) {
    test(`${locale}/blog/${slug} links the provider pages that own the provider queries`, () => {
      // A provider page the locale does not have (yandex in the scoped pt
      // and ja) keeps its English path, so expect what the renderer resolves.
      const hrefs = new Set(internalHrefs(slug, locale));
      for (const t of targets) {
        const expected = localizeHref(t, locale, { postLocales });
        assert.ok(hrefs.has(expected), `missing ${expected}`);
      }
    });
  }
}

test('the posts that earn search clicks are linked from the rest of the blog', () => {
  const incoming = (target) =>
    getAllPosts().filter((p) => p.slug !== target && internalHrefs(p.slug, 'en').includes(`/blog/${target}`)).length;
  assert.ok(incoming('connect-claude-to-email') >= 8, `connect-claude-to-email: ${incoming('connect-claude-to-email')}`);
  assert.ok(incoming('connect-chatgpt-to-email') >= 4, `connect-chatgpt-to-email: ${incoming('connect-chatgpt-to-email')}`);
  assert.ok(incoming('claude-imap-connector') >= 2, `claude-imap-connector: ${incoming('claude-imap-connector')}`);
});

test('shared inbox guides connect team and agency readers to setup and pricing', () => {
  const shared = 'shared-inbox-chatgpt-claude';
  const agency = 'ai-email-for-agencies-and-client-work';
  const multiple = 'multiple-email-accounts-in-claude-and-chatgpt';
  for (const locale of ['en', 'nb', 'es', 'fr']) {
    assert.ok(postLocales(shared).includes(locale), locale);
    const prefix = locale === 'en' ? '' : `/${locale}`;
    for (const slug of [agency, multiple]) {
      assert.ok(internalHrefs(slug, locale).includes(`${prefix}/blog/${shared}`), `${locale} ${slug}`);
    }
    const links = internalHrefs(shared, locale);
    for (const path of ['/pricing', '/connect/imap', '/for/business', `/blog/${agency}`]) {
      assert.ok(links.includes(prefix + path), prefix + path);
    }
    assert.ok(links.includes('/signup'), locale);
  }
});

test('Business guides link to Microsoft 365 setup and approvals in the reader’s language', () => {
  const multi = 'multiple-microsoft-365-accounts-in-claude';
  const review = 'approve-ai-agent-email-sends';
  for (const locale of ['en', 'nb', 'es', 'fr']) {
    const prefix = locale === 'en' ? '' : '/' + locale;
    assert.ok(postLocales(multi).includes(locale));
    assert.ok(postLocales(review).includes(locale));
    assert.ok(internalHrefs('connect-claude-to-email', locale).includes(prefix + '/blog/' + multi));
    assert.ok(internalHrefs(multi, locale).includes(prefix + '/blog/' + review));
    assert.ok(internalHrefs('ai-email-for-agencies-and-client-work', locale).includes(prefix + '/blog/' + review));
  }
});

test('Gemini articles link the relevant mailbox guides and lead back to setup', () => {
  const guides = ['outlook', 'yahoo', 'icloud', 'imap'];
  const comparison = 'gemini-email-connectors-compared';
  const multiple = 'connect-multiple-email-accounts-to-gemini';
  const setup = 'add-custom-mcp-server-to-gemini-app';
  const privacy = 'can-gemini-read-my-email';
  for (const slug of [setup, privacy, comparison, multiple, 'can-gemini-send-emails']) {
    const links = internalHrefs(slug, 'en');
    for (const provider of guides) {
      assert.ok(links.includes(`/connect/${provider}/gemini`), `${slug} → ${provider}`);
    }
    assert.ok(links.includes('/docs/gemini'), slug);
  }
  for (const slug of [setup, privacy, multiple, 'gemini-business-email-custom-domain']) {
    assert.ok(getPost(slug).content.includes('](/signup?client=gemini)'), slug);
  }
  for (const slug of [multiple, 'gemini-business-email-custom-domain', 'gemini-custom-apps-missing', 'can-gemini-send-emails']) {
    assert.ok(internalHrefs(comparison, 'en').includes('/blog/' + slug), slug);
  }
});
