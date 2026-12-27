import imapGuide from '@/lib/connect/imap-guide.json';
import { ImapGuide, ImapLinks } from './ImapGuide';
import { getTranslations } from 'next-intl/server';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { titleJoin } from '@/i18n/title-join.mjs';
import { Link } from '@/i18n/navigation';
import { Nav, Footer } from './Sections';
import { MIcon } from '../MarketingPrimitives';
import SetupBadges from './SetupBadges';
import RichText from './RichText';
import ConnectFolds, { ConnectFold } from './ConnectFolds';
import { providerSetup } from '@/lib/connect/content.mjs';
import { relatedProviders } from '@/lib/connect/release.mjs';
import { providerDisplayName, withLocalNames } from '@/lib/connect/display-name.mjs';
import { isLeadMailbox, leadAppGuides } from '@/lib/connect/locale-leads.mjs';
import { serverRows } from '@/lib/connect/local-servers.mjs';
import { organizerGuides } from '@/lib/connect/organizer-guides.mjs';
import { guideLinksFor } from '@/lib/connect/guides.mjs';
import { OAUTH_VERIFICATION_PENDING } from '@/lib/oauth/verification-status';
import { withProvider } from '@/lib/connect/multi-mailbox.mjs';
import { chatgptSection } from '@/lib/connect/chatgpt.mjs';
import { providerFaq } from '@/lib/connect/faq.mjs';
import { MODEL_VISIBLE_TOOL_COUNT } from '@/lib/public-facts.mjs';
import { clientsForLocale } from '@/lib/clients/clients.mjs';
import { PATH as LOOKUP_PATH, LOCALES as LOOKUP_LOCALES } from '@/lib/tools/email-settings-lookup.mjs';
import { UpdatedLine } from './PageDates';

/**
 * The client setup pages linked from the "Use this inbox in your AI app" line,
 * in this order, where the client page exists in the page's locale (and is not
 * held, which clientsForLocale already filters). The rest are one click away
 * through the hub link at the end of the line.
 */
export const PROVIDER_PAGE_CLIENTS = ['claude', 'chatgpt', 'cursor', 'vscode', 'codex', 'claude-code', 'cline', 'windsurf', 'gemini-cli'];

/** The space after a lead-in ("More guides:"). Full-width punctuation brings its own. */
const gapAfter = (text) => titleJoin(text ?? '', '');

/** How many of them stay in a language that puts its own apps first (locale-leads.mjs). */
const STANDARD_AFTER_LEAD = 4;

export function providerPageClients(locale, clients = clientsForLocale(locale)) {
  const available = new Map(clients.map((c) => [c.slug, c]));
  const standard = PROVIDER_PAGE_CLIENTS.filter((slug) => available.has(slug)).map((slug) => {
    const c = available.get(slug);
    return { slug, name: c.shortName ?? c.name, href: `/docs/${slug}` };
  });
  const lead = leadAppGuides(locale, clients);
  if (lead.length === 0) return standard;
  const rest = standard.filter((c) => !lead.some((l) => l.slug === c.slug));
  return [...lead, ...rest.slice(0, STANDARD_AFTER_LEAD)];
}

/**
 * What a shared string needs to know about a provider name to stay
 * grammatical: English "a" or "an" (it was "A IONOS inbox", "A iCloud Mail
 * inbox"), and French "de" or "d'" ("de IONOS"). English goes by sound, so
 * One.com and UOL take "a" and the spelled-out MDaemon and SFR take "an".
 * Locales that do not use an argument ignore it.
 */
export function nameGrammar(name) {
  const an = (/^[aeio]/i.test(name) && !/^one\b/i.test(name)) || /^(MDaemon|SFR)\b/.test(name);
  return { article: an ? 'an' : 'a', elide: /^[aeiou]/i.test(name) ? 'yes' : 'no' };
}

/**
 * A provider landing page, rendered on the server.
 *
 * This used to be a client component, for no reason: it has no state, no
 * effects and no handlers. That mattered once there were more than a handful of
 * providers, because `'use client'` here is what forced the copy to live in a
 * next-intl namespace, and the root layout serialises every namespace into
 * every marketing page. Rendering on the server lets the copy stay in
 * src/lib/connect/content, where only this page loads it. Nav and Footer are
 * still client components; they are the only things on the page that hydrate.
 */
export default async function ConnectProviderView({ air = false, locale, provider, content, multiMailbox = null, guides = null, moreGuides = [], chatgpt = null, clientGuides = null, hubLink = null, posts = [], dates = null }) {
  const t = withLocalNames(await getTranslations({ locale, namespace: 'connect' }), locale);
  // Only providers whose page exists in this locale: next-intl's Link adds the
  // locale prefix, so a provider missing here would be a link to a 404.
  const related = relatedProviders(provider.slug, 6, new Date(), locale);
  const organizer = organizerGuides(provider.slug, locale);
  // Posts of the page's own replace the guides every page has.
  const guideLinks = guides && posts.length === 0 ? guideLinksFor(content) : [];
  const appGuides = guides && isLeadMailbox(provider.slug, locale) ? leadAppGuides(locale, clientsForLocale(locale)) : [];
  const { connectable, howToName } = providerSetup(t, provider, content);
  const primaryAction = connectable ? (
    <a className="btn btn-primary btn-lg" href={withReadingLang(`/signup?provider=${provider.slug}`, locale)}>
      {t('cta.primary', { provider: provider.name })}
    </a>
  ) : (
    <Link className="btn btn-primary btn-lg" href="/connect">{t('related.all')}</Link>
  );
  const clientLinks = guides?.clientsIntro && connectable ? providerPageClients(locale) : [];
  const showLookup = Boolean(guides?.lookupLabel) && connectable && LOOKUP_LOCALES.includes(locale);
  const showGmailVerification = provider.slug === 'gmail' && OAUTH_VERIFICATION_PENDING;
  const ev = provider.evidence;
  const named = { provider: provider.name, ...nameGrammar(provider.name) };
  // The page decides whether this host gets the several-mailboxes and ChatGPT
  // blocks and passes their copy; the FAQ entries they add are the ones the
  // JSON-LD carries, because both come from providerFaq.
  const faq = providerFaq({ content, provider, multiMailbox, chatgptCopy: chatgpt?.copy });
  const gpt = chatgpt ? chatgptSection(chatgpt.copy, provider.name) : null;
  // Pages whose hosts people search for by name (ex4.mail.ovh.net,
  // smtp.purelymail.com) set `settingsTop`: the settings table moves straight
  // under the hero, gains any extra rows the page lists (OVH's numbered
  // Exchange and Email Pro hosts) and links the settings lookup tool. Every
  // other page keeps the table in its usual place, below the method callout.
  const settingsTop = content.settingsTop ?? null;
  const hasServers = provider.imap && provider.smtp;
  const verified = hasServers ? t('settings.verified', { date: ev.verifiedOn, host: provider.imap.host }) : null;
  const settingsSection = hasServers ? (
    <section className="section" id={air ? 'settings' : undefined} style={{ paddingTop: 40, paddingBottom: air ? undefined : 0 }}>
      <div className="container">
        <h2 className="providers-h2">{t('settings.title', named)}</h2>
        <p className="providers-sub">{t('settings.sub')}</p>
        <div className="comparison-wrap" role={air ? 'region' : undefined}
          aria-label={air ? t('settings.title', named) : undefined} tabIndex={air ? 0 : undefined}>
          <table className="comparison-tbl providers-conn-tbl">
            <thead>
              <tr>
                <th className="feat-col" style={{ minWidth: 150 }}>{t('settings.colProtocol')}</th>
                <th style={{ minWidth: 200 }}>{t('settings.colHost')}</th>
                <th style={{ minWidth: 110 }}>{t('settings.colPort')}</th>
                <th style={{ minWidth: 140 }}>{t('settings.colSecurity')}</th>
              </tr>
            </thead>
            <tbody>
              {serverRows(provider, locale).map(({ protocol, kind, host, port, security }) => (
                <tr key={`${kind}-${protocol}`}>
                  <td className="feat-name">{kind && `${kind} `}{t(`settings.${protocol}`)}</td>
                  <td className="tbl-val">
                    <code className="connect-host">{host}</code>
                  </td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>{port}</td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>
                    {t(`settings.security.${security}`)}
                  </td>
                </tr>
              ))}
              {settingsTop?.rows?.map((row) => (
                <tr key={`${row.label}-${row.port}`}>
                  <td className="feat-name">{row.label}</td>
                  <td className="tbl-val">
                    <code className="connect-host">{row.host}</code>
                  </td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>{row.port}</td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>
                    {t(`settings.security.${row.security}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="connect-verified">
          <MIcon name="check" size={13} color="var(--mint-600)" />{' '}
          {verified}
          {ev.authMechs?.length > 0 &&
            `${gapAfter(verified)}${t('settings.mechs', { mechs: ev.authMechs.join(', ') })}`}
        </p>
        {content.auth?.usernameForm && (
          <p className="connect-verified">
            <MIcon name="user" size={13} color="var(--fg-3)" />{' '}
            {t('settings.username')}{gapAfter(t('settings.username'))}{content.auth.usernameForm}
          </p>
        )}
        {settingsTop?.lookup?.href && (
          <p className="how-guide-link" style={{ marginTop: 12 }}>
            {settingsTop.lookup.intro}{gapAfter(settingsTop.lookup.intro)}
            {settingsTop.lookup.englishOnly
              ? <a href={settingsTop.lookup.href}>{settingsTop.lookup.label}</a>
              : <Link href={settingsTop.lookup.href}>{settingsTop.lookup.label}</Link>}
          </p>
        )}
      </div>
    </section>
  ) : null;

  // Pages whose readers can also use a built-in option (Outlook: Claude's
  // add-in and its Microsoft 365 connector) set `routes`: a comparison table
  // straight under the hero, because "how to connect Claude to Outlook" asks
  // which way to take before it asks for steps.
  const routes = content.routes ?? null;
  const routesSection = routes && (
    <section className="section" id="routes" style={{ paddingTop: 40, paddingBottom: air ? undefined : 0 }}>
      <div className="container">
        <h2 className="providers-h2">{routes.title}</h2>
        <p className="providers-sub">{routes.intro}</p>
        <div className="comparison-wrap connect-routes-wrap" role="region" aria-label={routes.title} tabIndex={0}>
          <table className="comparison-tbl providers-conn-tbl connect-routes">
            <thead>
              <tr>
                <th scope="col" className="feat-col" style={{ minWidth: 150, width: '18%' }}>{routes.colRoute}</th>
                <th scope="col" style={{ minWidth: 170 }}>{routes.colPlans}</th>
                <th scope="col" style={{ minWidth: 200 }}>{routes.colAccounts}</th>
                <th scope="col" style={{ minWidth: 260 }}>{routes.colLimits}</th>
              </tr>
            </thead>
            <tbody>
              {routes.rows.map((row) => (
                <tr key={row.name}>
                  <th scope="row" className="feat-name">{row.name}</th>
                  <td className="tbl-val" data-label={routes.colPlans}>{row.plans}</td>
                  <td className="tbl-val" data-label={routes.colAccounts}>{row.accounts}</td>
                  <td className="tbl-val" data-label={routes.colLimits}>{row.limits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="providers-sub" style={{ marginTop: 16 }}>{routes.note}</p>
      </div>
    </section>
  );

  const method = (
    <div className="connect-callout">
      <MIcon name="lock" size={20} color="var(--cobalt-600)" />
      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>{content.method.title}</h2>
        <p style={{ margin: 0, color: 'var(--fg-2)', fontSize: 14, lineHeight: 1.6 }}>
          <RichText>{content.method.body}</RichText>
        </p>
      </div>
    </div>
  );
  const badges = (
    <SetupBadges
      t={t}
      detail={content.hero.meta1}
      extra={provider.slug === 'office365' || !connectable ? content.hero.meta2 : null}
      connectable={connectable}
    />
  );
  const capabilities = connectable && (
    <section className="section principles">
      <div className="container">
        <div className="section-head principles-head">
          <div className="eye-label">{t('caps.eyebrow')}</div>
          <h2>{t('caps.title', named)}</h2>
          <p className="sub">{t('caps.sub', { provider: provider.name, toolCount: MODEL_VISIBLE_TOOL_COUNT })}</p>
        </div>
        <ol className="principle-list">
          {t.raw('capabilities').map((c, i) => (
            <li className="principle" key={i}>
              <div className="p-num">
                <span className="n">{String(i + 1).padStart(2, '0')}</span>
                <span className="t">{c.tag}</span>
              </div>
              <div className="p-body">
                <h3>{c.h}</h3>
                <p>{c.p}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );

  const imap = provider.slug === 'imap' && Object.hasOwn(imapGuide, locale);
  const intro = (
    <>
      {air && <Link className="air-guide-back" href="/connect">← {t('hub.breadcrumb')}</Link>}
      <div className="eye-label">{content.hero.eyebrow}</div>
      <h1 className="pricing-page-h1">
        {content.hero.titleLine1}{air ? titleJoin(content.hero.titleLine1, content.hero.titleLine2) : <br />}{content.hero.titleLine2}
      </h1>
      <p className="pricing-page-lead">{content.hero.lead}</p>
      {/*
        Optional pointer for the company-mailbox operator. /connect/imap
        sends them to /for/business: more than half of the business-domain
        mailboxes we see sit on a host with no brand of its own. The ten
        shared-host pages that lead with several mailboxes send them to
        /pricing, which is where the mailbox counts per plan are.
      */}
      {content.persona?.href && (
        <p className="how-guide-link" style={{ marginTop: 16 }}>
          {content.persona.intro}{gapAfter(content.persona.intro)}
          <Link href={content.persona.href}>{content.persona.label}</Link>
        </p>
      )}
      <UpdatedLine dates={dates} />
      <div className="hero-cta" style={{ marginTop: 24 }}>
        {primaryAction}
        <Link className="btn btn-secondary btn-lg" href="/docs">{t('cta.secondary')}</Link>
      </div>
      {imap && <ImapLinks locale={locale} />}
    </>
  );

  return (
    <div className={air ? 'air-guide' : undefined}>
      <Nav />

      <section className="pricing-page-hero">
        <div className="container">
          {air ? <div>{intro}</div> : intro}
          {air ? (
            <aside className="air-guide-panel">
              {method}
              {badges}
              <nav>
                <a href="#how">{connectable ? t('how.eyebrow') : howToName}</a>
                {settingsSection && <a href="#settings">{t('settings.colHost')}</a>}
                {content.gotchas?.length > 0 && <a href="#gotchas">{t('gotchas.eyebrow')}</a>}
                {faq.length > 0 && <a href="#faq">{t('faq.eyebrow')}</a>}
              </nav>
            </aside>
          ) : badges}
        </div>
      </section>

      {settingsTop && settingsSection}

      {routesSection}

      <section className="section" style={{ paddingTop: 56, paddingBottom: 0 }}>
        <div className="container">
          {/*
            Direct answer to the question the query actually asks. These pages
            ranked between 4.7 and 9.2 and returned zero clicks: the snippet had
            nothing quotable to pull. It sits just under the hero rather than in
            it, so the hero stays one lead line and the buttons.
          */}
          {content.hero.answer && (
            <p className="providers-sub">{content.hero.answer}</p>
          )}
          {gpt?.listed && (
            <p className="how-guide-link connect-chatgpt-listed">
              <a href={gpt.listed.href} rel="noopener">{gpt.listed.label}</a>
            </p>
          )}
          {/*
            One page per assistant for the providers that earn the most
            (lib/connect/client-guides). Anchors are those pages' H1s.
          */}
          {clientGuides?.links?.length > 0 && (
            <p className="how-guide-link connect-client-guides">
              {clientGuides.intro}{gapAfter(clientGuides.intro)}
              {clientGuides.links.map((g, i) => (
                <span key={g.client}>
                  {i > 0 && ' · '}
                  <Link href={g.href}>{g.label}</Link>
                </span>
              ))}
            </p>
          )}
          {!air && method}

          {/*
            Optional pointer to the page that actually connects this reader's
            mailbox. A Microsoft 365 seat resold by a web host is a Microsoft
            mailbox, so the host's page sends it to /connect/office365; Outlook
            and Microsoft 365 point at each other, since personal and work
            accounts differ only in the admin approval step.
          */}
          {content.seeAlso?.href && (
            <p className="how-guide-link" style={{ marginTop: 16 }}>
              {content.seeAlso.intro}{gapAfter(content.seeAlso.intro)}
              <Link href={content.seeAlso.href}>{content.seeAlso.label}</Link>
            </p>
          )}
          {/*
            Web host, cPanel and generic IMAP pages point at the own-domain
            hub, /connect/custom-domain, which links back to each of them.
            English only, like the hub (see its content.mjs).
          */}
          {hubLink && (
            <p className="how-guide-link" style={{ marginTop: 16 }}>
              {hubLink.intro}{gapAfter(hubLink.intro)}
              <Link href={hubLink.href}>{hubLink.label}</Link>
            </p>
          )}

          {organizer && (
            <p className="how-guide-link" style={{ marginTop: 16 }}>
              {organizer.intro}
              {organizer.links.map(({ href, label }) => (
                <span key={href}> · <Link href={href}>{label}</Link></span>
              ))}
            </p>
          )}

          {showGmailVerification && (
            <div className="connect-folds" style={{ marginTop: 16 }}>
              {/* t.raw: the body carries <b>, which t() rejects as an unknown rich-text tag. */}
              <ConnectFold icon="alert-triangle" color="var(--amber-700)" title={t('verificationNote.title')}>
                <p><RichText>{t.raw('verificationNote.body')}</RichText></p>
              </ConnectFold>
            </div>
          )}
        </div>
      </section>

      {!settingsTop && settingsSection}

      {!air && capabilities}

      <section className="section how" id="how" style={{ background: 'var(--bg-page)' }}>
        <div className={connectable && !air ? 'container connect-guide-setup' : 'container'}>
          <div className="section-head">
            <div className="eye-label">{t('how.eyebrow')}</div>
            <h2>{howToName}</h2>
            {connectable && <p className="sub">{t('how.sub')}</p>}
          </div>
          <div className="how-steps">
            {content.setup.map((s, i) => (
              <div className="step" key={i}>
                <span className="num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{s.h}</h3>
                <p><RichText>{s.p}</RichText></p>
              </div>
            ))}
          </div>
          {/*
            Exact-match link to the long-form guide for this provider. The
            product page and the guide used to compete for the same query and
            neither ranked; the guide now owns the instructional phrase and this
            link is what tells Google they are a pair rather than duplicates.
          */}
          {content.guide?.href && (
            <p className="how-guide-link">
              {content.guide.intro}{gapAfter(content.guide.intro)}
              {content.guide.englishOnly
                ? <a href={content.guide.href}>{content.guide.label}</a>
                : <Link href={content.guide.href}>{content.guide.label}</Link>}
            </p>
          )}
          {/*
            The blog walkthroughs that convert best, with generic anchors so the
            blog keeps the generic query and this page keeps the provider one.
            See lib/connect/guides.mjs.
          */}
          {guideLinks.length > 0 && (
            <p className="how-guide-link">
              {guides.intro}{gapAfter(guides.intro)}
              {guideLinks.map((g, i) => (
                <span key={g.key}>
                  {i > 0 && ' · '}
                  <Link href={g.href}>{guides[g.key]}</Link>
                </span>
              ))}
            </p>
          )}
          {posts.length > 0 && (
            <p className="how-guide-link connect-lead-posts">
              {guides?.moreIntro}{gapAfter(guides?.moreIntro)}
              {posts.map((post, i) => (
                <span key={post.href}>
                  {i > 0 && ' · '}
                  <Link href={post.href}>{post.label}</Link>
                </span>
              ))}
            </p>
          )}
          {/*
            Under-linked buyer posts, two per page by rotation (lib/connect/
            guides.mjs). An untranslated post is linked at its English URL.
          */}
          {guides?.moreIntro && moreGuides.length > 0 && (
            <p className="how-guide-link">
              {guides.moreIntro}{gapAfter(guides.moreIntro)}
              {moreGuides.map((g, i) => (
                <span key={g.key}>
                  {i > 0 && ' · '}
                  {g.localized
                    ? <Link href={g.href}>{guides[g.key]}</Link>
                    : <a href={g.href}>{guides[g.key]}</a>}
                </span>
              ))}
            </p>
          )}
          {/*
            The per-client setup pages. Client names are the anchors: they
            point at /docs/<client>, never at a blog post.
          */}
          {clientLinks.length > 0 && (
            <p className="how-guide-link connect-client-links">
              {guides.clientsIntro}{gapAfter(guides.clientsIntro)}
              {clientLinks.map((c, i) => (
                <span key={c.slug}>
                  {i > 0 && ' · '}
                  <Link href={c.href}>{c.name}</Link>
                </span>
              ))}
              {' · '}
              <Link href="/docs/clients">{guides.clientsAll}</Link>
            </p>
          )}
          {showLookup && (
            <p className="how-guide-link">
              {guides.lookupIntro}{gapAfter(guides.lookupIntro)}<Link href={LOOKUP_PATH}>{guides.lookupLabel}</Link>
            </p>
          )}
          <p className="how-guide-link">
            {t('matrix.intro')}{gapAfter(t('matrix.intro'))}<Link href="/docs/providers">{t('matrix.label')}</Link>
          </p>
        </div>
      </section>

      {/*
        How to use this mailbox from ChatGPT, right after the setup steps. The
        steps and the FAQ answer switch to the app-directory install when
        CHATGPT_DIRECTORY_LISTING_URL is set (lib/connect/chatgpt.mjs). The
        blog link is locale-aware only where the post is translated; anywhere
        else it is the English post at its unprefixed URL.
      */}
      {gpt && (
        <section className="section" id="chatgpt" style={{ paddingBottom: 0 }}>
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{gpt.eyebrow}</div>
              <h2>{gpt.title}</h2>
              <p className="sub">{gpt.sub}</p>
            </div>
            <ol className="connect-chatgpt-steps">
              {gpt.steps.map((s, i) => (
                <li key={i}><RichText>{s}</RichText></li>
              ))}
            </ol>
            {gpt.listing && (
              <p className="how-guide-link">
                <a href={gpt.listing.href} rel="noopener">{gpt.listing.label}</a>
              </p>
            )}
            <p className="how-guide-link">
              <Link href={gpt.docs.href}>{gpt.docs.label}</Link>
            </p>
            <p className="how-guide-link">
              {chatgpt.blog.localized
                ? <Link href={chatgpt.blog.href}>{gpt.blogLabel}</Link>
                : <a href={chatgpt.blog.href}>{gpt.blogLabel}</a>}
            </p>
          </div>
        </section>
      )}

      {imap && <ImapGuide locale={locale} />}

      {/*
        Every mailbox the company runs on this host, on one agent. Only on
        business, hosting, cPanel and self-hosted pages (lib/connect/multi-mailbox).
      */}
      {multiMailbox && (
        <section className="section" id="several-mailboxes" style={{ paddingBottom: 0 }}>
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{multiMailbox.eyebrow}</div>
              <h2>{withProvider(multiMailbox.title, provider.name)}</h2>
              <p className="sub">{withProvider(multiMailbox.body, provider.name)}</p>
              <p className="sub" style={{ marginTop: 12 }}>{multiMailbox.plans}</p>
            </div>
            {/* The plan line above names no price on purpose; this is where they are. */}
            <p className="how-guide-link">
              <Link href="/pricing">{multiMailbox.pricingLink}</Link>
            </p>
            <p className="how-guide-link">
              <Link href="/for/business">{multiMailbox.link}</Link>
            </p>
          </div>
        </section>
      )}

      {/*
        The part of the page that only we can write: what goes wrong with this
        specific provider, from the connection failures the product actually
        recorded. Every competing provider page is the same page with the name
        swapped; this section is why these are not.
      */}
      {content.gotchas?.length > 0 && (
        <section className="section" id="gotchas">
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{t('gotchas.eyebrow')}</div>
              <h2>{t('gotchas.title', { provider: provider.name })}</h2>
            </div>
            <ConnectFolds gotchas={content.gotchas} limitsTitle={t('limits.title', named)} limits={content.limits} />
          </div>
        </section>
      )}

      {air && capabilities}

      {faq.length > 0 && (
        <section className="section" id="faq" style={{ background: 'var(--bg-page)' }}>
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{t('faq.eyebrow')}</div>
              <h2>{t('faq.title', { provider: provider.name })}</h2>
            </div>
            <div className="connect-faq">
              {faq.map((f, i) => (
                <details className="connect-faq-item" key={i} open={i === 0}>
                  <summary><h3>{f.q}</h3></summary>
                  <p><RichText>{f.a}</RichText></p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/*
        Sibling links. With this site's backlink profile a page reachable only
        from the sitemap is a page that does not get crawled often enough to
        rank, so every provider page seeds the next six in its silo.
      */}
      {related.length > 0 && (
        <section className="section" id="related">
          <div className="container">
            <div className="section-head">
              <h2>{t('related.title')}</h2>
              <p className="sub">{t('related.sub', { toolCount: MODEL_VISIBLE_TOOL_COUNT })}</p>
            </div>
            <ul className="connect-related">
              {related.map((p) => (
                <li key={p.slug}>
                  <Link href={`/connect/${p.slug}`}>
                    {p.category === 'blocked'
                      ? providerDisplayName(p, locale)
                      : t('related.link', { provider: providerDisplayName(p, locale) })}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="how-guide-link">
              <Link href="/connect">{t('related.all')}</Link>
            </p>
            {/* The AI apps this language leads with, as far as their guides exist. */}
            {appGuides.length > 0 && (
              <>
                <p className="providers-sub" style={{ margin: '32px 0 12px' }}>{guides.clientsIntro}</p>
                <ul className="connect-related connect-lead-apps">
                  {appGuides.map((g) => (
                    <li key={g.slug}><Link href={g.href}>{g.name}</Link></li>
                  ))}
                </ul>
                <p className="how-guide-link">
                  <Link href="/docs/clients">{guides.clientsAll}</Link>
                </p>
              </>
            )}
          </div>
        </section>
      )}

      <section className="section cta-band">
        <div className="container">
          <h2>{content.ctaBand.title}</h2>
          <p className="sub">{content.ctaBand.sub}</p>
          <div className="hero-cta">
            {primaryAction}
            <Link className="btn btn-secondary btn-lg" href="/docs">{t('cta.secondary')}</Link>
          </div>
        </div>
      </section>

      <Footer locales={provider.locales} />
    </div>
  );
}
