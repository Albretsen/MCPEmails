import '../../../../styles/air/docs.css';
import { Fragment } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { metaAlternates, localePath, APP_URL, OG_LOCALE, OG_IMAGE } from '@/i18n/seo';
import { Nav, Footer } from '../../../../components/marketing/Sections';
import { BaiduDates, UpdatedLine } from '../../../../components/marketing/PageDates';
import { connectionAddressesCopy } from './content.mjs';
import { requireLocale } from '@/i18n/require-locale';
import { pageTitle } from '@/lib/seo/title.mjs';
import { DOCS_UPDATED, pageDates } from '@/lib/seo/page-dates.mjs';
import {
  ADDRESSES_CHECKED_ON,
  CONNECTION_ADDRESSES_PATH,
  RELAY_HOSTNAME,
  RELAY_IPV4,
  RELAY_IPV6,
  RELAY_PORTS,
} from '@/lib/email/outbound-addresses';

/**
 * The addresses MCPEmails connects to mail servers from (MCPE-19), for a
 * customer whose mail host only accepts allowlisted addresses. The addresses
 * come from src/lib/email/outbound-addresses.ts, the one place they are kept;
 * the connect help and the MCP tool errors link here.
 *
 * Server-rendered from content.mjs rather than messages/, so none of this copy
 * is serialised into other pages.
 */
const PATH = CONNECTION_ADDRESSES_PATH;

const VALUES = {
  ipv4: RELAY_IPV4.join(', '),
  host: RELAY_HOSTNAME,
  imapPort: String(RELAY_PORTS.imap),
  smtpPort: String(RELAY_PORTS.smtp),
  date: ADDRESSES_CHECKED_ON,
};

/** Fill `{name}` placeholders from VALUES. */
function fill(text) {
  return text.replace(/\{(\w+)\}/g, (whole, name) => VALUES[name] ?? whole);
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  const { meta } = connectionAddressesCopy(locale);
  return {
    title: pageTitle(meta.title),
    description: meta.description,
    alternates: metaAlternates(locale, PATH),
    openGraph: {
      type: 'article',
      url: localePath(locale, PATH),
      title: `${meta.title} · MCPEmails`,
      description: meta.description,
      locale: OG_LOCALE[locale],
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${meta.title} · MCPEmails`,
      description: meta.description,
      images: [OG_IMAGE.url],
    },
  };
}

/** `code`, **bold** and [text](https://...) in a copy string, and nothing else. */
function Inline({ text }) {
  return fill(text).split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const external = link[2].startsWith('https://');
      return external
        ? <a key={i} href={link[2]} rel="noopener" target="_blank">{link[1]}</a>
        : <Link key={i} href={link[2]}>{link[1]}</Link>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="t-code-inline">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export default async function ConnectionAddressesPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const copy = connectionAddressesCopy(locale);
  const url = localePath(locale, PATH);
  const dates = pageDates(locale, PATH, DOCS_UPDATED[PATH]);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        '@id': url,
        url,
        headline: copy.meta.title,
        description: copy.meta.description,
        inLanguage: locale,
        isPartOf: { '@id': `${APP_URL}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'MCPEmails', item: localePath(locale, '') },
          { '@type': 'ListItem', position: 2, name: copy.eyebrow, item: localePath(locale, '/docs') },
          { '@type': 'ListItem', position: 3, name: copy.breadcrumb },
        ],
      },
    ],
  };

  const rows = [
    [copy.table.rows.host, <code key="h" className="t-code-inline">{RELAY_HOSTNAME}</code>],
    [copy.table.rows.ipv4, RELAY_IPV4.map((ip) => <code key={ip} className="t-code-inline" data-relay-ipv4>{ip}</code>)],
    [copy.table.rows.ipv6, RELAY_IPV6.length > 0
      ? RELAY_IPV6.map((ip) => <code key={ip} className="t-code-inline">{ip}</code>)
      : copy.table.noIpv6],
    [copy.table.rows.ports, fill(copy.table.ports)],
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <BaiduDates url={url} title={copy.meta.title} description={copy.meta.description} dates={dates} />
      <div>
        <Nav />

        <section className="pricing-page-hero">
          <div className="container">
            <div className="eye-label">{copy.eyebrow}</div>
            <h1 className="pricing-page-h1">{copy.title}</h1>
            <p className="pricing-page-lead">{copy.lead}</p>
            <UpdatedLine dates={dates} />
          </div>
        </section>

        <section className="section" id="address" style={{ paddingTop: 40, paddingBottom: 0 }}>
          <div className="container" style={{ maxWidth: 760 }}>
            <h2 className="providers-h2">{copy.table.h}</h2>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label} style={{ borderBottom: '1px solid var(--border-1)' }}>
                    <th scope="row" style={{ textAlign: 'left', padding: '10px 12px 10px 0', fontWeight: 600, whiteSpace: 'nowrap' }}>{label}</th>
                    <td style={{ padding: '10px 0' }}>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ color: 'var(--fg-3)', fontSize: 13 }}>{fill(copy.table.checked)}</p>
          </div>
        </section>

        {copy.sections.map((section) => (
          <section className="section" id={section.id} key={section.id} style={{ paddingTop: 40, paddingBottom: section.id === 'outage' ? 64 : 0 }}>
            <div className="container" style={{ maxWidth: 760 }}>
              <h2 className="providers-h2">{section.h}</h2>
              {section.ordered ? (
                <ol className="read-only-list">
                  {section.items.map((item, i) => (
                    <li key={i}><Inline text={item} /></li>
                  ))}
                </ol>
              ) : (
                <ul className="read-only-list">
                  {section.items.map((item, i) => (
                    <li key={i}><Inline text={item} /></li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ))}

        <Footer />
      </div>
    </>
  );
}
