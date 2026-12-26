import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { Nav, Footer } from './Sections';
import { localePath, metaAlternatesFor, OG_LOCALE, OG_IMAGE } from '@/i18n/seo';
import { pageTitle } from '@/lib/seo/title.mjs';
import { guide, locales, paths, translations } from '@/lib/organizer/catalog';
import s from './Organizer.module.css';

export function organizerMetadata(locale, key) {
  const item = guide(locale, key);
  if (!item) return {};
  const { title, description, path } = item;
  return {
    title: pageTitle(title), description,
    alternates: metaAlternatesFor(locale, path, locales),
    openGraph: { title, description, type: 'article', locale: OG_LOCALE[locale], images: [OG_IMAGE], url: localePath(locale, path) },
    twitter: { card: 'summary_large_image', title, description, images: [OG_IMAGE.url] },
  };
}

export default function Organizer({ locale, pageKey }) {
  const english = guide('en', pageKey);
  if (!english) notFound();
  if (!locales.includes(locale)) permanentRedirect(english.path);
  setRequestLocale(locale);
  const item = guide(locale, pageKey);
  const { feature, title, description, path, h1, intro, prompt, answer, steps, caveat, faq, source } = item;
  const labels = translations[locale].labels;
  const google = pageKey.startsWith('google/');
  const isCalendar = feature === 'calendar';
  const prefix = locale === 'en' ? '' : '/' + locale;
  const other = isCalendar ? 'contacts' : 'calendar';
  const sibling = pageKey.includes('/') ? guide(locale, pageKey.split('/')[0] + '/' + other) : null;
  const related = source ? [guide(locale, feature), sibling, guide(locale, other)].filter(Boolean)
    : paths.slice(2).map(p => guide(locale, p.slice(9))).filter(g => g.feature === feature);
  const url = localePath(locale, path);
  const schema = {
    '@context': 'https://schema.org', '@type': 'WebPage', url, name: title, description, inLanguage: locale,
    breadcrumb: { '@type': 'BreadcrumbList', itemListElement: [
      { name: 'MCPEmails', item: localePath(locale, '/') },
      ...(source ? [{ name: labels[isCalendar ? 0 : 1], item: localePath(locale, '/' + feature) }] : []),
      { name: h1, item: url },
    ].map((crumb, i) => ({ '@type': 'ListItem', position: i + 1, ...crumb })) },
  };
  return <>
    <Nav />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
    <main className={s.page}>
      <section className={s.hero}>
        <div>
          <a className={s.kicker} href={prefix + '/' + feature}>MCPEmails / {labels[isCalendar ? 0 : 1]}</a>
          <h1>{h1}</h1>
          <p>{intro}</p>
          <a className="btn btn-primary" href={google ? prefix + '/' + feature : isCalendar ? '/dashboard/calendars' : '/dashboard/contacts'}>{labels[google ? 6 : isCalendar ? 9 : 10]} →</a>
          <small>{labels[11]}</small>
        </div>
        <figure className={s.demo}>
          <figcaption>{labels[2]}</figcaption>
          <blockquote><strong>{labels[3]}</strong>{prompt}</blockquote>
          <blockquote><strong>{labels[4]}</strong>{answer}</blockquote>
        </figure>
      </section>
      <section className={s.setup}>
        <h2>{labels[5]}</h2>
        <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
        <aside>{caveat} {source && <a href={source}>{labels[8]} ↗</a>}</aside>
      </section>
      <section>
        <h2>{labels[source ? 12 : 6]}</h2>
        <div className={s.links}>{related.map(g => <a href={prefix + g.path} key={g.path}>{g.title}<span aria-hidden>→</span></a>)}</div>
      </section>
      <section className={s.faq}>
        <h2>{labels[7]}</h2>
        {faq.map(([q,a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        <a href={prefix + '/' + other}>{guide(locale, other).title} →</a>
      </section>
    </main>
    <Footer locales={locales} />
  </>;
}
