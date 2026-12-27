'use client';

import { useAir } from '@/components/AirProvider';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { titleJoin } from '@/i18n/title-join.mjs';
import { LOCALES, PATH } from '@/lib/invoices/landing.mjs';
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

// What the picture shows, where Gmail and the local accounting software would be
// the wrong example. None of the programs in regions.ts is one from China, where
// the usual route is the accountant's mailbox or the ZIP file.
const SAMPLE = { zh: { mailbox: 'QQ邮箱', destination: '会计邮箱' } };

function Envelope({ c, destination, mailbox }) {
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
        <MIcon name={mailbox ? 'mail' : 'google'} /><span>{c.source} {mailbox || 'Gmail'}</span>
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

export default function InvoiceCollection({ c, locale, guides }) {
  const air = useAir();
  const t = useTranslations('home.footer');
  const hasLanding = LOCALES.includes(locale);
  const [country, setCountry] = useState(() => invoiceCountry(locale));
  const providers = invoiceProviders(locale, country);
  const isGuide = Boolean(c.provider);
  const sample = SAMPLE[locale];
  const featured = providers.filter(p => p.countries.includes(country));
  const others = providers.filter(p => !p.countries.includes(country));
  const redirect = hasLanding ? `/dashboard/invoices?region=${country}` : '/dashboard/invoices';
  const signup = withReadingLang(`/signup?redirect=${encodeURIComponent(redirect)}`, locale);
  const onStart = () => record('invoice_landing_cta', hasLanding ? country : null);

  useEffect(() => {
    // English is also the default route for browsers without a translated page.
    const language = navigator.language;
    const initial = language && (locale === 'en' || language.startsWith(`${locale}-`))
      ? invoiceCountry(language)
      : invoiceCountry(locale);
    const timer = setTimeout(() => {
      setCountry(initial);
      record('invoice_landing_view', hasLanding ? initial : null);
    }, 0);
    return () => clearTimeout(timer);
  }, [locale, hasLanding]);

  const countrySelect = !isGuide && (
    <label className={styles.selector}>
      <MIcon name="globe" />
      <select aria-label={c.country} value={country} onChange={e => setCountry(e.target.value)}>
        {invoiceCountries(locale).map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      </select>
      <MIcon name="chevron-down" size={16} />
    </label>
  );

  return (
    <>
      <Nav authRedirect={redirect} onGetStarted={onStart} />
      <main className={styles.page}>
        <div className={styles.masthead}>
          <section className={`container ${styles.hero}${isGuide ? ' ' + styles.guide : ''}`}>
            <div>
              <div className={styles.label}><MIcon name="inbox" size={17} />{c.eyebrow || c.label}</div>
              <h1>{c.title}{c.accent && <>{titleJoin(c.title, c.accent)}<em>{c.accent}</em></>}</h1>
              <p>{c.lead}</p>
              <div className={styles.actions}>
                <a className="btn btn-primary btn-lg" href={signup} onClick={onStart}>{c.cta} <MIcon name="arrow" /></a>
                <a href={isGuide ? "#steps" : "#software"}>{c.stepsTitle || c.secondary}<MIcon name="chevron-down" size={14} /></a>
              </div>
              <div className={styles.note}><MIcon name="lock" size={14} />{c.note}</div>
            </div>
            {air && !isGuide && !sample ? (
              <div className={styles.preview}>
                <Envelope c={c} destination={featured[0].name} />
                <div className={styles.previewChoice}>
                  <span>{c.country}</span>
                  {countrySelect}
                </div>
              </div>
            ) : <Envelope c={c} destination={isGuide ? c.name : sample?.destination ?? featured[0].name} mailbox={sample?.mailbox} />}
          </section>
        </div>
        <div className="container">
          {isGuide && <h2 className={styles.stepsTitle} id="steps">{c.stepsTitle}</h2>}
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
        {isGuide ? (
          <section className={styles.software}>
            <div className={`container ${styles.split}`}>
              <h2>{c.checkTitle}</h2>
              <div>
                <p>{c.check}</p>
                <a className={styles.guideLink} href={c.sourceUrl} rel="noreferrer" target="_blank">
                  {c.sourceLabel} <MIcon name="arrow" size={15} />
                </a>
              </div>
            </div>
          </section>
        ) : (
          <section className={styles.software} id="software">
            <div className={`container ${styles.split}`}>
              <div>
                <h2>{c.software}</h2>
                <p>{c.intro}</p>
                {countrySelect}
                {air && (
                  <div className={styles.actions}>
                    <a className="btn btn-primary btn-lg" href={signup} onClick={onStart}>{c.cta} <MIcon name="arrow" /></a>
                    <Link href="/pricing">{c.pricing || t('linkPricing')}</Link>
                  </div>
                )}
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
                {guides.map(guide => (
                  <Link key={guide.path} className={styles.guideLink} href={guide.path}>
                    <strong>{guide.title} <MIcon name="arrow" size={15} /></strong>
                    <span>{guide.text}</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}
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
              {isGuide && hasLanding ? <Link href={PATH}>{c.backLabel}</Link> : <Link href="/pricing">{c.pricing || t('linkPricing')}</Link>}
            </div>
          </div>
        </section>
      </main>
      <Footer locales={isGuide ? [locale] : LOCALES} />
    </>
  );
}
