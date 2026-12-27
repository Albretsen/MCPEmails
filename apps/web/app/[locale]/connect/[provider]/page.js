import '../../../../styles/air/connect.css';
import { airJourney } from '@/lib/experiments/air-journey';
import { notFound } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE, connectJsonLd } from '@/i18n/seo';
import { getProvider, providerLocales } from '@/lib/connect/providers.mjs';
import { localizeProvider, withLocalNames } from '@/lib/connect/display-name.mjs';
import { isLeadMailbox, leadPosts } from '@/lib/connect/locale-leads.mjs';
import { isViewable } from '@/lib/connect/release.mjs';
import { getProviderContent, providerParams, providerSetup } from '@/lib/connect/content.mjs';
import { getMultiMailboxCopy, showsMultiMailbox } from '@/lib/connect/multi-mailbox.mjs';
import { CHATGPT_BLOG_SLUG, chatgptBlogLink, getChatgptCopy, showsChatgpt } from '@/lib/connect/chatgpt.mjs';
import { providerFaq } from '@/lib/connect/faq.mjs';
import { getLocalizedPost, getPost, getPostLocales } from '@/lib/blog/posts';
import { getGuideCopy, moreGuideLinksFor } from '@/lib/connect/guides.mjs';
import { clientGuideLinksFor } from '@/lib/connect/client-guides.mjs';
import { stripTags } from '../../../../components/marketing/RichText';
import ConnectProviderView from '../../../../components/marketing/ConnectProviderView';
import { BaiduDates } from '../../../../components/marketing/PageDates';
import { requireLocale } from '@/i18n/require-locale';
import { hubLinkFor } from '../custom-domain/content.mjs';
import { pageTitle } from '@/lib/seo/title.mjs';
import { pageDates, providerUpdatedOn } from '@/lib/seo/page-dates.mjs';
import { PATH as LOOKUP_PATH, LOCALES as LOOKUP_LOCALES } from '@/lib/tools/email-settings-lookup.mjs';

/**
 * Flags the content links whose target has no page in `locale`, so the view
 * links the unprefixed English URL instead of a locale-prefixed one. Without
 * it /de/connect/outlook linked /de/blog/connect-outlook-microsoft-365-ai-agent-mcp
 * (a 308, the post has no de translation).
 */
function markEnglishOnlyLinks(content, locale) {
  if (locale === 'en') return content;
  const blogMissing = (href) => {
    const m = /^\/blog\/([^/#?]+)/.exec(href ?? '');
    if (!m) return false;
    const post = getPost(m[1]);
    return Boolean(post) && !getPostLocales(post).includes(locale);
  };
  const out = { ...content };
  if (content.guide?.href && blogMissing(content.guide.href)) {
    out.guide = { ...content.guide, englishOnly: true };
  }
  const lookup = content.settingsTop?.lookup;
  if (lookup?.href === LOOKUP_PATH && !LOOKUP_LOCALES.includes(locale)) {
    out.settingsTop = { ...content.settingsTop, lookup: { ...lookup, englishOnly: true } };
  }
  return out;
}

/**
 * "QQ邮箱 MCP 接入教程" and the line under it are two phrases, not one sentence
 * broken in two. A design that puts both on one line needs a colon there.
 */
function markTwoPhraseHeading(content) {
  const { titleLine1 } = content.hero;
  return titleLine1.endsWith('教程') ? { ...content, hero: { ...content.hero, titleLine1: `${titleLine1}：` } } : content;
}

/** Links to the posts a lead mailbox page has of its own, by their titles. */
function leadPostLinks(slug, locale) {
  return leadPosts(slug, locale)
    .map((postSlug) => getLocalizedPost(postSlug, locale))
    .filter((post) => post?.translated)
    .map((post) => ({ href: `/blog/${post.slug}`, label: post.title }));
}

/**
 * One landing page per email provider, at /connect/<slug>.
 *
 * The provider list, its verified IMAP/SMTP settings and which locales each
 * page exists in all come from src/lib/connect. Every slug must match
 * /connect/[a-z0-9-]+ or acquisition attribution silently drops the landing
 * path (safeLandingPath in src/lib/acquisition-context.mjs, and the CHECK
 * constraint on workspaces.acquisition_landing_path that mirrors it).
 */
export function generateStaticParams() {
  return providerParams();
}

export async function generateMetadata({ params }) {
  const { locale, provider: slug } = await params;
  requireLocale(locale);
  const provider = getProvider(slug);
  const content = await getProviderContent(locale, slug);
  if (!provider || !content || !isViewable(provider)) return {};
  const path = `/connect/${slug}`;
  const { title, description } = content.meta;
  return {
    title: pageTitle(title),
    description,
    alternates: metaAlternatesFor(locale, path, providerLocales(slug)),
    openGraph: {
      type: 'website',
      url: localePath(locale, path),
      title: `${title} · MCPEmails`,
      description,
      locale: OG_LOCALE[locale],
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} · MCPEmails`,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function ConnectProviderPage({ params }) {
  const { locale, provider: slug } = await params;
  requireLocale(locale);
  const registered = getProvider(slug);
  // Providers are released in waves (see lib/connect/release.mjs). A wave that
  // has not opened yet has no page at all, rather than a page carrying noindex:
  // a URL that 404s costs no crawl budget, and a noindex one still gets fetched.
  if (!registered || !isViewable(registered)) notFound();
  setRequestLocale(locale);
  // The name every shared string below interpolates: the brand, except on the
  // generic page, where "Generic IMAP" is translated, and on a mailbox with a
  // name of its own in this language (lib/connect/display-name).
  const provider = localizeProvider(registered, locale);

  const loaded = await getProviderContent(locale, slug);
  if (!loaded) notFound();
  const content = markTwoPhraseHeading(markEnglishOnlyLinks(loaded, locale));

  const t = withLocalNames(await getTranslations({ locale, namespace: 'connect' }), locale);
  // The Chinese mailboxes on /zh: ChatGPT and Claude are not offered in mainland
  // China, so the ChatGPT block and the guides about those two apps make way for
  // Chinese posts and the apps that are (lib/connect/locale-leads).
  const lead = isLeadMailbox(slug, locale);
  // Business, hosting, cPanel and self-hosted pages carry a block saying every
  // mailbox the company runs on this host connects to the same agent, plus a
  // matching FAQ entry (see lib/connect/multi-mailbox). Null everywhere else.
  const multiMailbox = showsMultiMailbox(provider) ? await getMultiMailboxCopy(locale) : null;
  // Every supported provider gets a "Use <provider> in ChatGPT" block and,
  // except Yahoo, a matching FAQ entry (see lib/connect/chatgpt). Null on the
  // limited pages.
  const chatgpt = showsChatgpt(provider) && !lead
    ? {
        copy: await getChatgptCopy(locale),
        blog: chatgptBlogLink(locale, getPostLocales(getPost(CHATGPT_BLOG_SLUG))),
      }
    : null;
  const faq = providerFaq({ content, provider, multiMailbox, chatgptCopy: chatgpt?.copy });
  const guides = await getGuideCopy(locale);
  const moreGuides = lead ? [] : moreGuideLinksFor({
    providerSlug: slug,
    content,
    locale,
    postLocales: (postSlug) => {
      const post = getPost(postSlug);
      return post ? getPostLocales(post) : ['en'];
    },
  });
  const clientGuides = await clientGuideLinksFor(slug, locale);
  const jsonLd = connectJsonLd(locale, {
    path: `/connect/${slug}`,
    title: content.meta.title,
    description: content.meta.description,
    howToName: providerSetup(t, provider, content).howToName,
    steps: content.setup.map((s) => ({ h: s.h, p: stripTags(s.p) })),
    faq: faq.map((f) => ({ q: f.q, a: stripTags(f.a) })),
    connectLabel: t('hub.breadcrumb'),
  });
  const path = `/connect/${slug}`;
  const dates = pageDates(locale, path, providerUpdatedOn(registered));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <BaiduDates url={localePath(locale, path)} title={content.meta.title} description={content.meta.description} dates={dates} />
      <ConnectProviderView air={await airJourney()} locale={locale} provider={provider} content={content} multiMailbox={multiMailbox} guides={guides} moreGuides={moreGuides} chatgpt={chatgpt} clientGuides={clientGuides} hubLink={hubLinkFor(locale, registered)} posts={leadPostLinks(slug, locale)} dates={dates} />
    </>
  );
}
