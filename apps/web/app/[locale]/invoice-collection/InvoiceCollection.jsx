'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { LOCALES } from '@/lib/invoices/landing.mjs';
import { invoiceCountry, invoiceCountries, invoiceProviders } from '@/lib/invoices/regions';
import { Nav, Footer } from '../../../components/marketing/Sections';
import { MIcon } from '../../../components/MarketingPrimitives';
import styles from './collection.module.css';

function record(event, region) {
  if (navigator.webdriver || navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return;
  fetch('/api/analytics/invoices', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, region }),
    keepalive: true,
  }).catch(() => {});
}

function Envelope({ c, destination }) {
  return (
    <div className={styles.art} aria-hidden="true">
      <div className={styles.envelope}>
        <div className={styles.back} />
        <div className={styles.sheet} />
        <div className={styles.paper}>
          <div><span>{c.document}</span><small>#0042</small></div>
          <div className={styles.lines} />
          <div className={styles.lines} />
          <div className={styles.lines} />
          <div className={styles.lines} />
        </div>
        <div className={styles.front} />
      </div>
      <div className={styles.source}>
        <MIcon name="google" /><span>{c.source} Gmail</span>
      </div>
      <div className={styles.stamp}>
        <span><MIcon name="check" size={22} strokeWidth={2.3} /></span>
        <div>{c.status}<strong>{destination}</strong></div>
      </div>
    </div>
  );
}

function Providers({ providers, guide }) {
  return providers.map(provider => (
    <article key={provider.id} id={provider.id} className={styles.provider}>
      <div>
        <h3>{provider.name}</h3>
        <p>{provider.hint}</p>
      </div>
      <a href={provider.guide} target="_blank" rel="noopener noreferrer" aria-label={`${provider.name} · ${guide}`}>
        {guide} <MIcon name="arrow" size={14} />
      </a>
    </article>
  ));
}

export default function InvoiceCollection({ c, locale }) {
  const [country, setCountry] = useState(() => invoiceCountry(locale));
  const providers = invoiceProviders(locale, country);
  const featured = providers.filter(p => p.countries.includes(country));
  const others = providers.filter(p => !p.countries.includes(country));
  const redirect = `/dashboard/invoices?region=${country}`;
  const signup = withReadingLang(`/signup?redirect=${encodeURIComponent(redirect)}`, locale);
  const onStart = () => record('invoice_landing_cta', country);

  useEffect(() => {
    // English is also the default route for browsers without a translated page.
    const language = navigator.language;
    const initial = language && (locale === 'en' || language.startsWith(`${locale}-`))
      ? invoiceCountry(language)
      : invoiceCountry(locale);
    const timer = setTimeout(() => {
      setCountry(initial);
      record('invoice_landing_view', initial);
    }, 0);
    return () => clearTimeout(timer);
  }, [locale]);

  return (
    <>
      <Nav authRedirect={redirect} onGetStarted={onStart} />
      <main className={styles.page}>
        <div className="container">
          <section className={styles.hero}>
            <div>
              <div className={styles.label}><MIcon name="inbox" size={17} />{c.label}</div>
              <h1>{c.title} <em>{c.accent}</em></h1>
              <p>{c.lead}</p>
              <div className={styles.actions}>
                <a className="btn btn-primary btn-lg" href={signup} onClick={onStart}>{c.cta} <MIcon name="arrow" /></a>
                <a href="#software">{c.secondary}<MIcon name="chevron-down" size={14} /></a>
              </div>
              <div className={styles.note}><MIcon name="lock" size={14} />{c.note}</div>
            </div>
            <Envelope c={c} destination={featured[0].name} />
          </section>
          <ol className={styles.steps}>
            {c.steps.map(([title, text], i) => (
              <li key={title}>
                <span>0{i + 1}</span>
                <h2>{title}</h2>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
        <section className={styles.software} id="software">
          <div className={`container ${styles.split}`}>
            <div>
              <h2>{c.software}</h2>
              <p>{c.intro}</p>
              <label className={styles.selector}>
                <MIcon name="globe" />
                <select aria-label={c.country} value={country} onChange={e => setCountry(e.target.value)}>
                  {invoiceCountries(locale).map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                </select>
                <MIcon name="chevron-down" size={16} />
              </label>
            </div>
            <div>
              <div aria-live="polite" className={styles.destinations}>
                <Providers providers={featured} guide={c.guide} />
              </div>
              <details key={country}>
                <summary>{c.others}<MIcon name="chevron-down" /></summary>
                <Providers providers={others} guide={c.guide} />
              </details>
              <p>{c.fallback}</p>
            </div>
          </div>
        </section>
        <section className={`container ${styles.split}`} id="faq">
          <div><h2>{c.faqTitle}</h2></div>
          <div>
            {c.faq.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<MIcon name="chevron-down" /></summary>
                <p>{answer}</p>
              </details>
            ))}
            <div className={styles.actions}>
              <a className="btn btn-primary btn-lg" href={signup} onClick={onStart}>{c.cta} <MIcon name="arrow" /></a>
              <Link href="/pricing">{c.pricing}</Link>
            </div>
          </div>
        </section>
      </main>
      <Footer locales={LOCALES} />
    </>
  );
}
