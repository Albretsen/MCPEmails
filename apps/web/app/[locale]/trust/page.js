import '../../../styles/air/trust.css';
import Link from 'next/link';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE } from '@/i18n/seo';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { Nav, Footer } from '../../../components/marketing/Sections';
import { DPA_PDF_PATH } from '../dpa/content.mjs';
import { trustPageCopy, TRUST_LINKS, TRUST_LOCALES } from './content.mjs';
import '../../../styles/trust.css';

/**
 * /trust: one page a business buyer or their IT reviewer can read instead of
 * writing to support. Each card is a short claim with a link to the place that
 * explains it in full (mostly /security). Every claim here is checked against
 * the code; see the header of content.mjs before changing one.
 */
const PATH = '/trust';
const SECURITY_EMAIL = 'security@mcpemails.com';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const { meta } = trustPageCopy(locale);
  return {
    title: pageTitle(meta.title),
    description: meta.description,
    // A locale without its own text shows the English one, and says so here.
    alternates: metaAlternatesFor(TRUST_LOCALES.includes(locale) ? locale : 'en', PATH, TRUST_LOCALES),
    openGraph: {
      type: 'website',
      url: localePath(locale, PATH),
      title: `${meta.title} · MCPEmails`,
      description: meta.description,
      locale: OG_LOCALE[locale],
      images: [OG_IMAGE],
    },
  };
}

function Target({ href, children, className }) {
  if (href.startsWith('http') || href.endsWith('.pdf')) {
    return <a className={className} href={href}>{children}</a>;
  }
  return <Link className={className} href={href}>{children}</Link>;
}

export default async function TrustPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const c = trustPageCopy(locale);
  const docHref = { ...TRUST_LINKS.docs, dpa: DPA_PDF_PATH };

  return (
    <div className="trust-page">
      <Nav />

      <section className="pricing-page-hero" style={{ paddingBottom: 24 }}>
        <div className="container" style={{ maxWidth: 960 }}>
          <div className="eye-label">{c.eyebrow}</div>
          <h1 className="pricing-page-h1" style={{ fontSize: 'clamp(32px, 5vw, 48px)' }}>{c.title}</h1>
          <p className="trust-lead">{c.lead}</p>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 8, paddingBottom: 48 }}>
        <div className="container" style={{ maxWidth: 960 }}>
          <div className="trust-grid">
            {c.cards.map((card) => (
              <div className="trust-card" id={card.id} key={card.id}>
                <h2>{card.title}</h2>
                <p>{card.body}</p>
                {card.link && TRUST_LINKS.cards[card.id] && (
                  <Target className="trust-link" href={TRUST_LINKS.cards[card.id]}>{card.link}</Target>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0, paddingBottom: 80 }}>
        <div className="container" style={{ maxWidth: 960 }}>
          <h2 className="trust-h2">{c.docsTitle}</h2>
          <ul className="trust-docs">
            {c.docs.map((doc) => (
              <li key={doc.id}>
                <Target href={docHref[doc.id]}>{doc.label}</Target>
                <span>{doc.note}</span>
              </li>
            ))}
          </ul>
          <h2 className="trust-h2" style={{ marginTop: 40 }}>{c.contactTitle}</h2>
          <p className="trust-contact">
            {c.contactBody} <a href={`mailto:${SECURITY_EMAIL}`}>{SECURITY_EMAIL}</a>
          </p>
        </div>
      </section>

      <Footer locales={TRUST_LOCALES} />
    </div>
  );
}
