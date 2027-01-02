import Syntax from '../Syntax';
import yaml from 'highlight.js/lib/languages/yaml';
import { createHighlighter } from '@/lib/syntax.mjs';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { Nav, Footer } from './Sections';
import SetupBadges from './SetupBadges';
import RichText from './RichText';
import { wholeWords } from './wholeWords';
import { CLIENT_LOGOS } from '../dashboard/clientLogos';
import { MCP_URL, getClient, localizedClient, relatedClients, seeAlsoClients } from '@/lib/clients/clients.mjs';
import { mailboxHref } from '@/lib/blog/links.mjs';
import { orderClients, signupClientParam } from '@/lib/clients/preferred.mjs';
import { geminiProviderLinks } from '@/lib/connect/client-guides.mjs';
import { withClientIntent } from '@/lib/connect/intent-carry.mjs';
import { clientUi, fill } from '@/lib/clients/ui.mjs';
import { customChatGPTSetup } from '@/lib/clients/custom-setup.mjs';
import { docsPageInstallAction } from '@/lib/clients/install-links.mjs';
import DocsInstallCta, { DocsCopyButton } from './DocsInstallCta';
import ConnectFolds, { ConnectFold } from './ConnectFolds';
import { UpdatedLine } from './PageDates';
import { clientUpdatedOn, pageDates } from '@/lib/seo/page-dates.mjs';
import { ARABIC_GUIDE_PATH } from '@/lib/acquisition-browser-language.mjs';

/** "Setup guide in Arabic", the link text for /docs/claude-email-arabic. */
const ARABIC_GUIDE_LABEL = 'دليل إعداد Claude بالعربية';

const OTHER_LANGUAGES = {
  en: 'Guide in another language', nb: 'Veiledning på et annet språk',
  es: 'Guía en otro idioma', fr: 'Guide dans une autre langue',
  de: 'Anleitung in einer anderen Sprache', it: 'Guida in un’altra lingua',
  pt: 'Guia em outro idioma', ja: '他の言語のガイド',
  ko: '다른 언어로 된 가이드', zh: '其他语言版本的指南',
};

/**
 * A per-client setup page, rendered on the server.
 *
 * Server component on purpose. It has no state, no effects and no handlers,
 * and rendering it on the server is what lets the copy live in
 * src/lib/clients/content instead of a next-intl namespace that would ship to
 * every marketing page. Only navigation and interactive controls hydrate.
 *
 * Every class name used here already exists in styles/marketing.css, borrowed
 * from the provider landing pages and the docs page. DocsInstallCta handles install actions,
 * clipboard access and the phone check.
 */

/** The client's logo glyph on a tile in its brand colour, or the first letter of its name on a neutral one. */
function ClientLogo({ name, color, logo, size = 44 }) {
  const g = CLIENT_LOGOS[logo];
  const glyph = Math.round(size * 0.56);
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 11,
        background: g ? color : '#1F2937',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        marginBottom: 18,
      }}
    >
      {g ? (
        <svg width={glyph} height={glyph} viewBox={g.viewBox} fill="currentColor" aria-hidden="true">
          <path d={g.d} fillRule={g.fillRule} />
        </svg>
      ) : (
        <span aria-hidden="true" style={{ fontSize: glyph, fontWeight: 600, lineHeight: 1 }}>{[...name][0].toUpperCase()}</span>
      )}
    </div>
  );
}

const highlight = createHighlighter({ yaml });
function CodeBlock({ label, code, language, copyLabels, wrap = false }) {
  return (
    <div className="docs-code-wrap">
      <div className="docs-code-bar">
        <span className="docs-code-lang">{label}</span>
        {copyLabels && <DocsCopyButton text={code} labels={copyLabels} />}
      </div>
      <pre className="docs-pre" style={wrap ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } : undefined}><code><Syntax code={code} language={language} highlight={highlight} /></code></pre>
    </div>
  );
}

/**
 * The sibling links, with the visitor's AI assistant (src/lib/clients/preferred.mjs)
 * first: moved up when it is already in the list, otherwise put in front of a
 * list one shorter. Never the page's own client or one in the see-also list
 * beside the steps, never a client without copy in this locale.
 */
export function relatedForVisitor(slug, locale, preferred) {
  const related = relatedClients(slug, locale);
  if (!preferred || preferred === slug) return related;
  if (seeAlsoClients(slug, locale).some((c) => c.slug === preferred)) return related;
  if (related.some((c) => c.slug === preferred)) return orderClients(related, preferred, (c) => c.slug);
  const extra = getClient(preferred);
  if (!extra || !extra.locales.includes(locale)) return related;
  return [localizedClient(extra, locale), ...related.slice(0, Math.max(0, related.length - 1))];
}

/** Links to other clients' setup pages. */
function ClientLinks({ clients, label }) {
  return (
    <ul className="connect-related">
      {clients.map((c) => (
        <li key={c.slug}>
          <Link href={`/docs/${c.slug}`}>{fill(label, { client: c.name })}</Link>
        </li>
      ))}
    </ul>
  );
}

/** `postLocales(slug)`: the languages a blog post exists in (posts.js). The page passes it in, so this file loads without the posts. */
export default async function ClientSetupView({ locale, client: entry, content, preferred = null, air = false, postLocales = () => ['en'] }) {
  const client = localizedClient(entry, locale);
  const t = await getTranslations({ locale, namespace: 'connect' });
  const ui = clientUi(locale).page;
  const providers = client.slug === 'gemini' ? await geminiProviderLinks(locale) : [];
  const heading = (text) => wholeWords(text, locale);
  const seeAlso = seeAlsoClients(client.slug, locale);
  const related = relatedForVisitor(client.slug, locale, preferred);
  // The signup buttons name this page's client, so onboarding starts on it.
  const signupHref = withClientIntent(withReadingLang('/signup', locale), signupClientParam(client.slug));
  const name = client.shortName ?? client.name;
  const isTerminal = client.configFile === 'terminal';
  const configLabel = isTerminal ? ui.config.terminal : (client.configFile ?? ui.config.json);
  const config = client.config ? client.config(MCP_URL) : null;
  const found = docsPageInstallAction(client.slug, { locale, mcpUrl: MCP_URL });
  // Cowork needs a paid Claude plan, so the Claude Free note does not apply there.
  const install = found && client.slug === 'cowork' ? { ...found, note: undefined } : found;

  // Read just the localized manual fallback on the server. Do not ship the
  // dashboard catalog to public pages or assume a deep link opened the form.
  const manualClaude = air && client.slug === 'claude'
    ? (await import(`../../messages/${locale}/dashboard.json`)).default.clients.claude.step1 : null;
  const custom = air && customChatGPTSetup(client.slug, MCP_URL, locale);

  const arabicGuide = client.slug === 'claude' && (
    <a href={ARABIC_GUIDE_PATH} lang="ar" dir="rtl" hrefLang="ar">{ARABIC_GUIDE_LABEL}</a>
  );
  const setup = (
    <>
      <section className="section how" id="how" style={{ background: 'var(--bg-page)' }}>
        <div className="container">
          <div className="section-head">
            <div className="eye-label">{ui.how.eyebrow}</div>
            <h2>{heading(fill(ui.how.title, { client: client.name }))}</h2>
            <p className="sub">{content.prompt?.intro ?? ui.how.sub}</p>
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

          {content.prompt && (
            <CodeBlock label={content.prompt.label} code={fill(content.prompt.text, { url: MCP_URL })} copyLabels={ui.install} wrap />
          )}

          {/* The client's listing in its own directory (ChatGPT: Any Mailbox), when there is one. */}
          {client.listingUrl && content.listingLink && (
            <p className="how-guide-link">
              <a href={client.listingUrl} target="_blank" rel="noopener noreferrer">{content.listingLink}</a>
            </p>
          )}

          {config && (
            <div style={{ maxWidth: 820, marginTop: 28 }}>
              <CodeBlock language={isTerminal ? 'bash' : client.configFile?.endsWith('.yaml') ? 'yaml' : 'json'} label={configLabel} code={config} copyLabels={air ? ui.install : null} />
            </div>
          )}

          {client.guide && (
            <p className="how-guide-link">
              {fill(client.guideIsMcp === false ? ui.guideLink.plain : ui.guideLink.intro, { client: client.name })}{' '}
              <a href={client.guide} target="_blank" rel="noopener noreferrer">{client.guide}</a>
            </p>
          )}
          {/* The blog walkthrough for this client, where one exists (clients.mjs `post`). */}
          {client.post && (
            <p className="how-guide-link">
              {ui.postLink.intro}{' '}
              <Link href={client.post.href}>{ui.postLink[client.post.key]}</Link>
            </p>
          )}
          <p className="how-guide-link">
            {ui.providers.intro} <Link href="/docs/providers">{ui.providers.label}</Link>
          </p>
          {/*
            The Arabic Claude guide exists under the English route only, so a
            plain <a> to the unprefixed path. Its label is written in Arabic on
            every locale, like a language-switcher option, because it is for
            readers of Arabic.
          */}
          {!air && arabicGuide && <p className="how-guide-link">{arabicGuide}</p>}
          {/*
            Pages about the same product family (SEE_ALSO in clients.mjs). Beside
            the steps, where a reader on the wrong page notices: five products
            are called Copilot.
          */}
          {seeAlso.length > 0 && (
            <div className="docs-see-also">
              <h3>{ui.seeAlso}</h3>
              <ClientLinks clients={seeAlso} label={ui.related.link} />
            </div>
          )}
        </div>
      </section>

      {/* One line per mailbox, each with a link to its own page (ChatGPT). */}
      {content.mailboxes?.items?.length > 0 && (
        <section className="section" id="mailboxes">
          <div className="container">
            <div className="section-head">
              <h2>{heading(content.mailboxes.title)}</h2>
              <p className="sub"><RichText>{content.mailboxes.sub}</RichText></p>
            </div>
            <ul className="docs-mailboxes">
              {content.mailboxes.items.map((m) => (
                <li key={m.href}>
                  <h3>{m.name}</h3>
                  <p><RichText>{m.p}</RichText></p>
                  <a href={mailboxHref(m.href, locale, { postLocales })}>{m.link}</a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );

  return (
    <div className="docs-setup">
      <Nav />

      <section className="pricing-page-hero">
        <div className="container">
          <ClientLogo name={name} color={client.color} logo={client.logo} />
          <div className="eye-label">{content.hero.eyebrow}</div>
          <h1 className="pricing-page-h1">
            {heading(content.hero.titleLine1)}<br />{heading(content.hero.titleLine2)}
          </h1>
          <p className="pricing-page-lead">{content.hero.lead}</p>
          <UpdatedLine dates={pageDates(locale, `/docs/${client.slug}`, clientUpdatedOn(client.slug))} />
          {install ? (
            <DocsInstallCta
              action={install}
              command={install.command && <Syntax language="bash" code={install.command} />}
              clientName={install.client === 'claude' ? 'Claude' : name}
              signupHref={signupHref}
              labels={{ ctaPrimary: ui.ctaPrimary, ctaSecondary: ui.ctaSecondary, ...ui.install }}
            />
          ) : (
            <div className="hero-cta" style={{ marginTop: 24 }}>
              <a className="btn btn-primary btn-lg" href={signupHref}>{ui.ctaPrimary}</a>
              <Link className="btn btn-secondary btn-lg" href="/docs">{ui.ctaSecondary}</Link>
            </div>
          )}
          {(manualClaude || custom) && (
            <div className="docs-manual-install">
              {manualClaude ? <p>{manualClaude}</p> : <>
                <a href={custom.href} target="_blank" rel="noopener noreferrer">{custom.label}</a>
                <ol>{custom.steps.map(step => <li key={step}>{step}</li>)}</ol>
                <p>{custom.note}</p>
              </>}
              <div className="docs-manual-url">
                <code>{MCP_URL}</code>
                <DocsCopyButton text={MCP_URL} labels={ui.install} />
              </div>
            </div>
          )}
          <SetupBadges
            t={t}
            detail={content.hero.meta1}
            extra={client.slug === 'n8n' ? content.hero.meta0 : null}
          />
        </div>
      </section>

      {providers.length > 0 && (
        <section className="section connect-intro" id="mailboxes" style={{ paddingBlock: 32 }}>
          <div className="container">
            <h2 className="providers-h2">{heading(content.hero.providersTitle)}</h2>
            <ul className="connect-related" style={{ marginTop: 16 }}>
              {providers.map(({ href, label }) => (
                <li key={href}><Link href={href}>{label}</Link></li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {air && setup}

      {/*
        The endpoint, the transport and which of the two auth paths this client
        takes. Whether a client does OAuth or wants a bearer key is the single
        fact that decides whether someone's setup completes, and it is the fact
        a generic "paste the URL" page leaves out. Under the table sits the
        direct answer to the query (hero.answer), quotable on its own: the
        provider pages ranked and returned no clicks until they carried one.
        The auth detail folds under that, and the optional worked example
        ("cursor gmail mcp") closes the section.
      */}
      <section className="section connect-intro">
        <div className="container">
          <h2 className="providers-h2">{heading(ui.endpoint.title)}</h2>
          <p className="providers-sub">{content.hero.answer ?? fill(ui.endpoint.sub, { client: client.name })}</p>
          <div className="comparison-wrap">
            <table className="comparison-tbl providers-conn-tbl">
              <thead>
                <tr>
                  <th className="feat-col">{ui.endpoint.colField}</th>
                  <th>{ui.endpoint.colValue}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="feat-name">{ui.endpoint.fieldUrl}</td>
                  <td className="tbl-val"><code className="connect-host">{MCP_URL}</code></td>
                </tr>
                <tr>
                  <td className="feat-name">{ui.endpoint.fieldTransport}</td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>{ui.endpoint.transport}</td>
                </tr>
                <tr>
                  <td className="feat-name">{ui.endpoint.fieldAuth}</td>
                  <td className="tbl-val" style={{ fontSize: 13 }}>
                    {client.auth === 'oauth' ? ui.endpoint.authOauth : ui.endpoint.authKey}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="connect-folds" style={{ marginTop: 16 }}>
            <ConnectFold icon="lock" color="var(--cobalt-600)" title={content.method.title}>
              <p><RichText>{content.method.body}</RichText></p>
            </ConnectFold>
          </div>
          {content.answerSection?.title && (
            <div className="connect-intro-block">
              <h2 className="providers-h2">{heading(content.answerSection.title)}</h2>
              <p className="providers-sub"><RichText>{content.answerSection.body}</RichText></p>
            </div>
          )}
          {/*
            Optional: for agents whose usual email path is a local IMAP skill
            holding the mailbox password (OpenClaw, Hermes), the side-by-side
            that answers "why not just use that skill?". Every row must stay
            true of our side: scopes, approval hold, revocation and the log
            are all enforced server-side.
          */}
          {content.comparison?.rows?.length > 0 && (
            <div className="connect-intro-block" id="oauth-vs-password">
              <h2 className="providers-h2">{heading(content.comparison.title)}</h2>
              <p className="providers-sub"><RichText>{content.comparison.sub}</RichText></p>
              <div className="comparison-wrap">
                {/* Its cells are sentences: on a phone each row stacks, so the last column is not off screen. */}
                <table className="comparison-tbl providers-conn-tbl connect-routes">
                  <thead>
                    <tr>
                      <th scope="col" className="feat-col" aria-label={content.comparison.colLabel} />
                      <th scope="col">{content.comparison.colA}</th>
                      <th scope="col">{content.comparison.colB}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.comparison.rows.map((r, i) => (
                      <tr key={i}>
                        <th scope="row" className="feat-name">{r.label}</th>
                        <td className="tbl-val" style={{ fontSize: 13 }} data-label={content.comparison.colA}>{r.a}</td>
                        <td className="tbl-val" style={{ fontSize: 13 }} data-label={content.comparison.colB}>{r.b}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {content.comparison.note && (
                <p className="providers-sub" style={{ marginTop: 12 }}><RichText>{content.comparison.note}</RichText></p>
              )}
            </div>
          )}
          {air && arabicGuide && (
            <p className="docs-guide-language">
              <span>{OTHER_LANGUAGES[locale] ?? OTHER_LANGUAGES.en}</span>
              {arabicGuide}
            </p>
          )}
        </div>
      </section>

      {!air && setup}

      {/*
        A second way in, after the main one. On ChatGPT: the custom MCP server
        on chatgpt.com, for anyone the Any Mailbox plugin does not reach.
        Rendered only when the content carries `fallback`.
      */}
      {content.fallback?.steps?.length > 0 && (
        <section className="section" id="fallback">
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{content.fallback.eyebrow}</div>
              <h2>{heading(content.fallback.title)}</h2>
              <p className="sub"><RichText>{content.fallback.sub}</RichText></p>
            </div>
            <div className="how-steps">
              {content.fallback.steps.map((s, i) => (
                <div className="step" key={i}>
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <h3>{s.h}</h3>
                  <p><RichText>{s.p}</RichText></p>
                </div>
              ))}
            </div>
            {client.fallbackCommand && (
              <CodeBlock language="bash" label={ui.config.terminal} code={client.fallbackCommand(MCP_URL)} copyLabels={ui.install} />
            )}
            {client.fallbackGuide && (
              <p className="how-guide-link">
                <a href={client.fallbackGuide} target="_blank" rel="noopener noreferrer">{client.fallbackGuide}</a>
              </p>
            )}
          </div>
        </section>
      )}

      {/*
        The part only we can write: what goes wrong in this specific client.
        Every competing per-client page is the same page with the name swapped.
      */}
      {content.gotchas?.length > 0 && (
        <section className="section" id="gotchas">
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{ui.gotchas.eyebrow}</div>
              <h2>{heading(fill(ui.gotchas.title, { client: name }))}</h2>
            </div>
            <ConnectFolds gotchas={content.gotchas} limitsTitle={ui.limits.title} limits={content.limits} />
          </div>
        </section>
      )}

      {content.faq?.length > 0 && (
        <section className="section" id="faq" style={{ background: 'var(--bg-page)' }}>
          <div className="container">
            <div className="section-head">
              <div className="eye-label">{ui.faq.eyebrow}</div>
              <h2>{heading(fill(ui.faq.title, { client: client.name }))}</h2>
            </div>
            <div className="connect-faq">
              {content.faq.map((f, i) => (
                <details className="connect-faq-item" key={i} open={i === 0}>
                  <summary><h3>{f.q}</h3></summary>
                  <p><RichText>{f.a}</RichText></p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {client.slug === 'gemini' && locale === 'en' && (
        <section className="section" id="gemini-email-guides">
          <div className="container">
            <div className="section-head"><h2>Using email in Gemini</h2></div>
            <ul className="connect-related">
              <li><Link href="/blog/connect-multiple-email-accounts-to-gemini">Connect multiple email accounts</Link></li>
              <li><Link href="/blog/can-gemini-send-emails">Send and reply to email</Link></li>
              <li><Link href="/blog/gemini-business-email-custom-domain">Use a business email address</Link></li>
              <li><Link href="/blog/gemini-custom-apps-missing">Find missing custom apps</Link></li>
              <li><Link href="/blog/gemini-email-connectors-compared">Compare email connectors</Link></li>
              <li><Link href="/blog/can-gemini-read-my-email">Check what Gemini can read</Link></li>
            </ul>
          </div>
        </section>
      )}

      {related.length > 0 && (
        <section className="section" id="related">
          <div className="container">
            <div className="section-head">
              <h2>{heading(ui.related.title)}</h2>
              <p className="sub">{ui.related.sub}</p>
            </div>
            <ClientLinks clients={related} label={ui.related.link} />
            <p className="how-guide-link">
              <Link href="/docs/clients">{ui.related.all}</Link>
              {' · '}
              <Link href="/connect">{ui.connect.label}</Link>
            </p>
          </div>
        </section>
      )}

      <section className="section cta-band">
        <div className="container">
          <h2>{heading(content.ctaBand.title)}</h2>
          <p className="sub">{content.ctaBand.sub}</p>
          <div className="hero-cta">
            <a className="btn btn-primary btn-lg" href={signupHref}>{ui.ctaPrimary}</a>
            <Link className="btn btn-secondary btn-lg" href="/docs">{ui.ctaSecondary}</Link>
          </div>
        </div>
      </section>

      <Footer locales={client.locales} />
    </div>
  );
}
