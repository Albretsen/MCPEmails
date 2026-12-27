'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { MIcon } from '../MarketingPrimitives';

/** The mailboxes under the search field, unless the page names its own. */
const SHORTCUTS = ['gmail', 'icloud', 'outlook', 'office365', 'imap'];

function normalize(value) {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\s.-]/gu, '');
}

export default function ConnectDirectory({ groups, copy, shortcuts = SHORTCUTS }) {
  const [query, setQuery] = useState('');
  const providers = groups.flatMap((group) => group.providers);
  const domainQuery = query.trim().split('@').pop().toLowerCase();
  const term = normalize(domainQuery);
  // A pasted address with a known domain should not also match other
  // providers sharing that IMAP server (Gmail and Google Workspace).
  const exact = query.includes('@') && providers.some((p) => p.domain === domainQuery);
  const visible = term ? groups.map((group) => ({
    ...group,
    providers: group.providers.filter(({ slug, name, domain, host, terms = [] }) =>
      exact ? domain === domainQuery : [slug, name, domain, host, ...terms].some((value) => value && normalize(value).includes(term))),
  })).filter((group) => group.providers.length) : groups;
  const popular = shortcuts.map((slug) => providers.find((p) => p.slug === slug)).filter(Boolean);
  const count = visible.reduce((total, group) => total + group.providers.length, 0);

  return (
    <main className="air-directory">
      <section className="pricing-page-hero">
        <div className="container">
          <div>
            <div className="eye-label">{copy.directory}</div>
            <h1 className="pricing-page-h1">{copy.title}</h1>
            <p className="pricing-page-lead">{copy.lead}</p>
            <label className="air-directory-search">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
              </svg>
              <input type="search" autoComplete="off" aria-label={copy.search} placeholder={copy.search}
                value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            {!term && (
              <div className="air-directory-popular">
                {popular.map((p) => <Link key={p.slug} href={`/connect/${p.slug}`}>{p.name}</Link>)}
              </div>
            )}
          </div>
          <Image src="/air/connect.svg" alt="" width={360} height={200} unoptimized />
        </div>
      </section>
      <div className="container">
        <div role="status" className="air-directory-total">
          {copy.directory} <span>{count}</span>
        </div>
        {!term && (
          <nav aria-label={copy.directory} className="connect-silo-nav">
            {groups.map((g) => (
              <a key={g.id} href={`#${g.anchor}`}>{g.label} <span>{g.providers.length}</span></a>
            ))}
          </nav>
        )}
        {visible.map((g) => (
          <section className="air-directory-group" id={g.anchor} key={g.id}>
            <h2>{g.label}</h2>
            <ul className="connect-index">
              {g.providers.map((p) => (
                <li key={p.slug}>
                  <Link href={`/connect/${p.slug}`}>
                    <span>{p.name}{p.host && <code>{p.host}</code>}</span>
                    <MIcon name="arrow" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {count > 0 && (
          <div className="air-directory-notes">
            <p>{copy.answer}</p>
            <p><MIcon name="check" size={16} /> {copy.verified}</p>
          </div>
        )}
      </div>
    </main>
  );
}
