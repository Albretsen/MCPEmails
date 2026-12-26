import '../../../styles/air/trust.css';
import '../../../styles/dpa.css';
import { Fragment } from 'react';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { localePath, metaAlternatesFor, OG_LOCALE, OG_IMAGE } from '@/i18n/seo';
import { requireLocale } from '@/i18n/require-locale';
import { LEGAL_ENTITY_NAME, LEGAL_ORG_NUMBER, LEGAL_POSTAL_ADDRESS } from '@/lib/email/legal';
import { pageTitle } from '@/lib/seo/title.mjs';
import LegalReader, { LegalSection } from '../trust/LegalReader';
import { Nav, Footer } from '../../../components/marketing/Sections';
import { IMPRESSUM_COPY, fillImpressumText } from './content.mjs';

/**
 * /de/impressum: the provider identification § 5 DDG asks for. German only;
 * the other locale prefixes 404 and their footers link section 1 of the terms,
 * which states the same facts. Owner, register and contact address must match
 * the COMPANY_* constants on the terms page (consumer-law-copy.test.mjs).
 */
const PATH = '/impressum';
const LOCALES = Object.keys(IMPRESSUM_COPY);
const EMAIL = 'legal@mcpemails.com';
const VALUES = {
  entity: LEGAL_ENTITY_NAME,
  owner: 'Asgeir Albretsen',
  orgNumber: LEGAL_ORG_NUMBER,
  register: 'Foretaksregisteret',
  address: LEGAL_POSTAL_ADDRESS.replace(/Norway$/, 'Norwegen'),
  email: EMAIL,
};

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  if (!LOCALES.includes(locale)) return {};
  const { meta } = IMPRESSUM_COPY[locale];
  return {
    title: pageTitle(meta.title),
    description: meta.description,
    alternates: metaAlternatesFor(locale, PATH, LOCALES),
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

/** Fill the tokens; link the email address and the contact form path. */
function Line({ text }) {
  return fillImpressumText(text, VALUES)
    .split(/([\w.+-]+@mcpemails\.com|mcpemails\.com\/de\/help)/)
    .map((part, i) => {
      if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
      return part.includes('@')
        ? <a key={i} href={`mailto:${part}`}>{part}</a>
        : <Link key={i} href="/help">{part}</Link>;
    });
}

export default async function ImpressumPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  if (!LOCALES.includes(locale)) notFound();
  setRequestLocale(locale);
  const c = IMPRESSUM_COPY[locale];

  return (
    <div className="trust-page">
      <Nav />

      <section className="pricing-page-hero" style={{ paddingBottom: 32 }}>
        <div className="container" style={{ maxWidth: 800 }}>
          <div className="eye-label">{c.eyebrow}</div>
          <h1 className="pricing-page-h1" style={{ fontSize: 'clamp(32px, 5vw, 48px)' }}>{c.title}</h1>
          <p className="dpa-version">{c.lead}</p>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 16, paddingBottom: 80 }}>
        <LegalReader className="dpa-body">
          {c.sections.map((section) => (
            <LegalSection className="dpa-section" id={section.id} key={section.id} title={section.h}>
              <p>
                {section.lines.map((line, i) => (
                  <Fragment key={i}>{i > 0 && <br />}<Line text={line} /></Fragment>
                ))}
              </p>
            </LegalSection>
          ))}
        </LegalReader>
      </section>

      <Footer locales={LOCALES} />
    </div>
  );
}
