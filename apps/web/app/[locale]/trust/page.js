import '../../../styles/air/trust.css';
import { setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { metaAlternatesFor, localePath, OG_LOCALE, OG_IMAGE } from '@/i18n/seo';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { Nav, Footer } from '../../../components/marketing/Sections';
import { DPA_PDF_PATH, DPA_VERSION } from '../dpa/content.mjs';
import { signingMode, signingPath } from '../dpa/sign/config.mjs';
import { trustPageCopy, TRUST_LOCALES } from './content.mjs';
import { questionnaire } from './questionnaire.mjs';
import { reviewCopy, REVIEW_CONTACT } from './review.mjs';
import Answers from './Answers';
import SecurityPlans from './SecurityPlans';
import './review.css';

const PATH = '/trust';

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
    alternates: metaAlternatesFor(locale, PATH, TRUST_LOCALES),
    openGraph: {
      type: 'website', url: localePath(locale, PATH), title: meta.title,
      description: meta.description, locale: OG_LOCALE[locale], images: [OG_IMAGE],
    },
  };
}

function Download({ href, title, date, label, locale }) {
  return (
    <a href={href} download className="review-file" aria-label={label || title}>
      <svg width="24" height="28" viewBox="0 0 24 28" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
        <path d="M3 1h11l7 7v17a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1Z"/><path d="M14 1v7h7M6 14h11M6 18h8"/>
      </svg>
      <span>{title}<small>PDF · <time dateTime={date}>{new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(date))}</time></small></span>
      <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7" fill="none" aria-hidden="true">
        <path d="M10 2v11m-5-5 5 5 5-5M2 13v4h16v-4"/>
      </svg>
    </a>
  );
}

export default async function TrustPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const c = reviewCopy(locale);
  const file = questionnaire(locale);
  const sign = signingPath(locale);
  const prefix = locale === 'en' ? '' : '/' + locale;
  const region = trustPageCopy(locale).cards.find(card => card.id === 'region');
  return (
    <div className="trust-page">
      <Nav />
      <main className="review">
        <header className="review-hero">
          <div className="review-wrap review-intro">
            <div>
              <div className="review-brand">MCPEmails · Any Mailbox</div>
              <h1>{c.title}</h1>
              <p>{c.lead}</p>
            </div>
            <div className="review-pack">
              <Download {...file} label={c.download} locale={locale} />
              <Download href={DPA_PDF_PATH} title={c.docs[0][0]} date={DPA_VERSION} locale={locale} />
              <div className="review-actions">
                <a href={prefix + '/dpa'}>{c.read}</a>
                {sign && <a href={sign}>{signingMode() === 'preview' ? c.preview : c.sign} →</a>}
              </div>
            </div>
          </div>
        </header>
        <div className="review-wrap">
          <nav className="review-jumps" aria-label={c.title}>
            <a href="#questions">{c.questions}</a>
            <a href="#security-plans">{c.plans}</a>
            <a href="#professions">{c.professions}</a>
            <a href="#documents">{c.documents}</a>
          </nav>
          <section className="review-block review-faq" id="questions">
            <h2>{file.title}</h2>
            <Answers sections={file.sections} signingPath={sign} search={c.search} empty={c.empty} />
            <a className="review-ask" href={prefix + REVIEW_CONTACT}>{c.ask} →</a>
          </section>
          <section id="region" className="review-region">
            <h2>{region.title}</h2>
            <div><p>{region.body}</p><a href={prefix + '/security#subprocessors'}>{c.docs[1][0]} →</a></div>
          </section>
          <div className="review-block"><SecurityPlans locale={locale} /></div>
          <section className="review-block review-sectors" id="professions">
            <h2>{c.before}</h2>
            <p>{c.sensitive}</p>
            <div>{c.sectors.map(([name, advice]) =>
              <div key={name}><h3>{name}</h3><p>{advice}</p></div>)}</div>
          </section>
          <section className="review-block review-docs" id="documents">
            <div><h2>{c.documents}</h2><p>{c.included}</p>
              <a href="mailto:privacy@mcpemails.com">privacy@mcpemails.com</a>
            </div>
            <div>{c.docs.map(([label, href]) =>
              <a href={prefix + href} key={href}>{label}<span aria-hidden="true">→</span></a>)}
              <a href="https://github.com/Albretsen/MCPEmails">GitHub <span aria-hidden="true">↗</span></a>
            </div>
          </section>
        </div>
      </main>
      <Footer locales={TRUST_LOCALES} />
    </div>
  );
}
