import imapGuide from '@/lib/connect/imap-guide.json';
import { GuidePlans, ImapGuide, ImapLinks } from './ImapGuide';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { Link } from '@/i18n/navigation';
import { clientUi } from '@/lib/clients/ui.mjs';
import { Nav, Footer } from './Sections';
import RichText from './RichText';
import { CopyValues } from './DocsInstallCta';

/**
 * A per-assistant guide page (/connect/<provider>/claude or /chatgpt),
 * rendered on the server. One query, one page: the H1 is the query, the
 * answer comes first, then the numbered steps and a short FAQ. The page links
 * back to its provider page and across to the other assistant's guide.
 * Copy and data: src/lib/connect/client-guides.mjs.
 */
export default function ConnectClientGuideView({ air = false, locale, providerSlug, guide, locales }) {
  const signup = withReadingLang(`/signup?provider=${providerSlug}${guide.client === 'gemini' ? '&client=gemini' : ''}`, locale);
  const imap = providerSlug === 'imap' && Object.hasOwn(imapGuide, locale);
  const intro = (
    <>
      {air && <Link className="air-guide-back" href={guide.parent.href}>← {guide.providerShort}</Link>}
      <div className="eye-label">{guide.eyebrow}</div>
      <h1 className="pricing-page-h1">{guide.h1}</h1>
      <p className="pricing-page-lead">{guide.answer}</p>
      <div className="hero-cta" style={{ marginTop: 24 }}>
        <a className="btn btn-primary btn-lg" href={signup}>{guide.ui.ctaPrimary}</a>
        {guide.listing && (
          <a className="btn btn-secondary btn-lg" href={guide.listing.href}>
            {guide.listing.label}
          </a>
        )}
      </div>
      <p className="how-guide-link" style={{ marginTop: 12 }}>{guide.ui.ctaNote}</p>
      {imap && <ImapLinks locale={locale} />}
    </>
  );

  return (
    <div className={air ? 'air-guide' : undefined}>
      <Nav />

      <section className="pricing-page-hero">
        <div className="container">
          {air ? <div>{intro}</div> : intro}
          {air && (
            <aside className="air-guide-panel">
              <h2>{guide.stepsTitle}</h2>
              <ol>
                {guide.steps.map((step, i) => (
                  <li key={i}><a href={`#step-${i + 1}`}>{step.h}</a></li>
                ))}
              </ol>
            </aside>
          )}
        </div>
      </section>

      <section className="section how" id="how" style={{ background: 'var(--bg-page)' }}>
        <div className={!air ? 'container connect-guide-setup' : 'container'}>
          <div className="section-head">
            <h2>{guide.stepsTitle}</h2>
          </div>
          <div className="how-steps">
            {guide.steps.map((s, i) => (
              <div className="step" key={i} id={air ? `step-${i + 1}` : undefined}>
                <span className="num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{s.h}</h3>
                <p><RichText>{s.p}</RichText></p>
              </div>
            ))}
          </div>
          {locale === 'en' && providerSlug === 'outlook' && guide.client === 'gemini' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 24, maxWidth: 960, marginTop: 28 }}>
              <figure style={{ margin: 0 }}>
                <img src="/guides/choose-outlook.png" alt="Connect an inbox dialog showing Outlook for Hotmail and Microsoft 365" loading="lazy" width="468" height="454" style={{ width: '100%', maxWidth: 468, height: 'auto', borderRadius: 16 }} />
                <figcaption>Choose Outlook, including for a Hotmail address.</figcaption>
              </figure>
              <figure style={{ margin: 0 }}>
                <img src="/guides/connect-outlook.png" alt="Connect Outlook dialog with Connect with Microsoft and the administrator approval link" loading="lazy" width="468" height="444" style={{ width: '100%', maxWidth: 468, height: 'auto', borderRadius: 16 }} />
                <figcaption>Sign in with Microsoft. If your organization requires approval, use the <Link href="/docs/microsoft-365-admin-consent">administrator approval guide</Link>.</figcaption>
              </figure>
            </div>
          )}
          {guide.copy && <CopyValues fields={guide.copy} labels={clientUi(locale).page.install} />}
          {guide.note && <p className="how-guide-link">{guide.note}</p>}
          <p className="how-guide-link">
            <Link href={guide.clientDocs.href}>{guide.clientDocs.label}</Link>
          </p>
        </div>
      </section>

      {imap ? <ImapGuide locale={locale} /> : <GuidePlans locale={locale} />}

      <section className="section" id="faq">
        <div className="container">
          <div className="section-head">
            <h2>{guide.ui.faqTitle}</h2>
          </div>
          <div className="connect-faq">
            {guide.faq.map((f, i) => (
              <details className="connect-faq-item" key={i} open={i === 0}>
                <summary><h3>{f.q}</h3></summary>
                <p><RichText>{f.a}</RichText></p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="related" style={{ background: 'var(--bg-page)' }}>
        <div className="container">
          <div className="section-head">
            <h2>{guide.ui.relatedTitle}</h2>
          </div>
          <ul className="connect-related">
            <li><Link href={guide.parent.href}>{guide.parent.label}</Link></li>
            <li><Link href={guide.sibling.href}>{guide.sibling.label}</Link></li>
            {guide.seeAlso.map((page) => (
              <li key={page.href}><Link href={page.href}>{page.label}</Link></li>
            ))}
          </ul>
        </div>
      </section>

      <Footer locales={locales} />
    </div>
  );
}
