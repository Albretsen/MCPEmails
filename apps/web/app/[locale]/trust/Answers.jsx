'use client';

import { useState } from 'react';

// Searches stay in this page. No URL parameters or query analytics.
function normalize(value) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function Answer({ text, signingPath }) {
  return text.split(/(\/dpa\/sign|privacy@mcpemails\.com)/).map((part, i) => {
    if (part === '/dpa/sign' && signingPath) return <a key={i} href={signingPath}>{part}</a>;
    if (part === 'privacy@mcpemails.com') return <a key={i} href={`mailto:${part}`}>{part}</a>;
    return part;
  });
}

export default function Answers({ sections, search, empty, signingPath }) {
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState('');
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const filtering = terms.length > 0;
  const visible = sections.map(({ title, items }) => ({
    title,
    items: items.filter(({ q, a }) => {
      const text = normalize([title, q, a].join(' '));
      return terms.every(term => text.includes(term));
    }),
  }));
  const hasResults = visible.some(section => section.items.length);
  return (
    <>
      <label className="review-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
        </svg>
        <input aria-label={search} type="search" placeholder={search} autoComplete="off"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="review-answers">
        <div className="review-topics">
          {sections.map(({ title }, i) =>
            <button type="button" key={title} aria-pressed={!filtering && active === i}
              onClick={() => { setQuery(''); setActive(i); }}>
              {title}<span aria-hidden="true">›</span>
            </button>)}
        </div>
        <div aria-live="polite" className="review-matches">
          {!hasResults && <p>{empty}</p>}
          {visible.map(({ title, items }, i) =>
            items.length > 0 && (
              <div key={title} className="review-group" data-active={filtering || active === i}>
                <h3>{title}</h3>
                {items.map(({ q, a }) => (
                  <details key={(filtering ? 'search-' : '') + q} open={filtering || undefined}>
                    <summary>{q}</summary>
                    <p><Answer text={a} signingPath={signingPath} /></p>
                  </details>
                ))}
              </div>
            ))}
        </div>
      </div>
      <noscript><style>{'.review-answers .review-group { display:block } .review-answers .review-topics, .review-search { display:none }'}</style></noscript>
    </>
  );
}
