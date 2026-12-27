import { airJourney } from '@/lib/experiments/air-journey';
import AirPersonaHero from './AirPersonaHero';
import { Link } from '@/i18n/navigation';
import { Nav, Footer } from './Sections';
import { MIcon } from '../MarketingPrimitives';
import RichText from './RichText';
import { withReadingLang } from '@/i18n/reading-lang.mjs';

/**
 * /for/<profession>, rendered on the server. Same sections and class names as
 * BusinessView, so the persona pages look like siblings, but driven by arrays
 * so each profession can carry its own number of points. Copy and rules:
 * src/lib/personas/verticals.mjs. `data` and `replies` (what the reader asks
 * for, and the English mail the assistant drafts from it) are optional.
 */
export default async function VerticalView({ copy, locale, locales }) {
  const { hero, pains, day, replies, safety, data, providers, faq, ctaBand } = copy;
  const signup = withReadingLang('/signup', locale);

  const air = await airJourney();

  return (
    <div className={air ? 'air-persona' : undefined}>
      <Nav />

      {air ? (
        <AirPersonaHero hero={hero} signup={signup} prompt={day.prompts[0]} />
      ) : (
        <section className="pricing-page-hero">
          <div className="container">
            <div className="eye-label">{hero.eyebrow}</div>
            <h1 className="pricing-page-h1">
              {hero.titleLine1}<br />{hero.titleLine2}
            </h1>
            <p className="pricing-page-lead">{hero.lead}</p>
            <div className="hero-cta" style={{ marginTop: 24 }}>
              <a className="btn btn-primary btn-lg" href={signup}>{hero.ctaPrimary}</a>
              <a className="btn btn-secondary btn-lg" href="#day">{hero.ctaSecondary}</a>
            </div>
          </div>
        </section>
      )}

      <section className="section principles">
        <div className="container">
          <div className="section-head principles-head">
            <div className="eye-label">{pains.eyebrow}</div>
            <h2>{pains.title}</h2>
            <p className="sub">{pains.sub}</p>
          </div>
          <ol className="principle-list">
            {pains.items.map((item, i) => (
              <li className="principle" key={i}>
                <div className="p-num">
                  <span className="n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="t">{item.tag}</span>
                </div>
                <div className="p-body">
                  <h3>{item.h}</h3>
                  <p><RichText>{item.p}</RichText></p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" id="day" style={{ paddingTop: 64, paddingBottom: 80, background: 'var(--bg-page)' }}>
        <div className="container">
          <div className="section-head" style={{ marginBottom: 32 }}>
            <div className="eye-label">{day.eyebrow}</div>
            <h2 style={{ fontSize: 36 }}>{day.title}</h2>
            <p className="sub">{day.sub}</p>
          </div>
          <ul className="founder-prompts">
            {day.prompts.slice(air ? 1 : 0).map((p, i) => (
              <li key={i} className="founder-prompt">
                <span className="founder-prompt-mark" aria-hidden="true">&gt;_</span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
          {day.guide && (
            <p className="how-guide-link">
              <Link href={day.guide.href}>{day.guide.label}</Link>
            </p>
          )}
        </div>
      </section>

      {replies && (
        <section className="section" id="replies" style={{ paddingTop: 0, paddingBottom: 80, background: 'var(--bg-page)' }}>
          <div className="container">
            <div className="section-head" style={{ marginBottom: 32 }}>
              <div className="eye-label">{replies.eyebrow}</div>
              <h2 style={{ fontSize: 36 }}>{replies.title}</h2>
              <p className="sub">{replies.sub}</p>
            </div>
            <div className="founder-does-grid">
              {replies.items.map((item) => (
                <div className="founder-does-card" key={item.tag}>
                  <h3>{item.tag}</h3>
                  <p>{item.ask}</p>
                  <p lang="en" style={{ whiteSpace: 'pre-line', marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border-1)' }}>{item.reply}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section principles" id="control">
        <div className="container">
          <div className="section-head principles-head">
            <div className="eye-label">{safety.eyebrow}</div>
            <h2>{safety.title}</h2>
            <p className="sub">{safety.sub}</p>
          </div>
          <div className="founder-does-grid">
            {safety.items.map((item, i) => (
              <div className="founder-does-card" key={i}>
                <div className="founder-does-icon">
                  <MIcon name={item.icon} size={20} color="var(--mint-600)" />
                </div>
                <h3>{item.h}</h3>
                <p>{item.p}</p>
              </div>
            ))}
          </div>
          <p className="how-guide-link">
            <Link href="/security">{safety.link}</Link>
          </p>
        </div>
      </section>

      {data && (
        <section className="section" id="data" style={{ background: 'var(--bg-page)' }}>
          <div className="container">
            <div className="section-head" style={{ marginBottom: 24 }}>
              <div className="eye-label">{data.eyebrow}</div>
              <h2 style={{ fontSize: 36 }}>{data.title}</h2>
            </div>
            <ul className="founder-prompts">
              {data.items.map((p, i) => (
                <li key={i} className="founder-prompt">
                  <MIcon name="check" size={14} color="var(--mint-600)" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <p className="how-guide-link">
              {data.links.map((l, i) => (
                <span key={l.href}>
                  {i > 0 && ' · '}
                  <Link href={l.href}>{l.label}</Link>
                </span>
              ))}
            </p>
          </div>
        </section>
      )}

      <section className={'section' + (data ? ' principles' : '')} id="providers" style={data ? undefined : { background: 'var(--bg-page)' }}>
        <div className="container">
          <div className="section-head" style={{ marginBottom: 24 }}>
            <div className="eye-label">{providers.eyebrow}</div>
            <h2 style={{ fontSize: 36 }}>{providers.title}</h2>
            <p className="sub">{providers.sub}</p>
          </div>
          <div className="hero-cta" style={{ marginTop: 8, flexWrap: 'wrap' }}>
            {providers.ctas.map((c) => (
              <Link key={c.href} className="btn btn-secondary" href={c.href}>{c.label}</Link>
            ))}
          </div>
          <p className="how-guide-link">
            <Link href="/docs/providers">{providers.matrix}</Link>
          </p>
        </div>
      </section>

      <section className="section" id="faq">
        <div className="container">
          <div className="section-head" style={{ marginBottom: 32 }}>
            <div className="eye-label">{faq.eyebrow}</div>
            <h2 style={{ fontSize: 36 }}>{faq.title}</h2>
          </div>
          <div className="connect-faq">
            {faq.items.map((item, i) => (
              <details className="connect-faq-item" key={i} open={i === 0}>
                <summary><h3>{item.q}</h3></summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="pricing-cta-band">
        <div className="container">
          <h2 className="pricing-cta-h">{ctaBand.title}</h2>
          <p className="pricing-cta-sub">{ctaBand.sub}</p>
          <div className="pricing-cta-btns">
            <a className="btn btn-primary btn-lg" href={signup}>{ctaBand.ctaPrimary}</a>
            <Link className="btn btn-on-dark btn-lg" href={ctaBand.secondaryPath ?? '/docs'}>{ctaBand.ctaSecondary}</Link>
          </div>
        </div>
      </section>

      <Footer locales={locales} />
    </div>
  );
}
