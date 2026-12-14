'use client';

import { useState } from 'react';
import { publishedReviews, REVIEW_SOURCES } from '../../../components/marketing/reviews.mjs';
import s from './journey.module.css';

// Use exactly the testimonials published by the site and its JSON-LD.
// The external profile is a link, never a quote or a rating.
const reviews = publishedReviews();

export function ReviewCarousel() {
  const [index, setIndex] = useState(0);
  const multiple = reviews.length > 1;
  return <section className={s.quote} aria-label="Customer reviews" aria-roledescription={multiple ? 'carousel' : undefined}>
    <div aria-live="polite" aria-atomic="true">
      {reviews.map((review, i) => <figure key={review.id} hidden={i !== index}>
        <p aria-label={review.rating+' out of 5 stars'}>{'★'.repeat(review.rating)}</p>
        <blockquote>“{review.body}”</blockquote>
        <figcaption><a href={review.url}>{review.author}</a>{review.company && ' · '+review.company}</figcaption>
      </figure>)}
    </div>
    {multiple && <div className={s.pager}>
      <button aria-label="Previous review" onClick={() => setIndex((index + reviews.length - 1) % reviews.length)}>←</button>
      <span>{index+1} / {reviews.length}</span>
      <button aria-label="Next review" onClick={() => setIndex((index + 1) % reviews.length)}>→</button>
    </div>}
    <nav className={s.sources} aria-label="Review sources">
      {reviews[index]?.sourceUrl && <a href={reviews[index].sourceUrl}>Read on {REVIEW_SOURCES[reviews[index].source].label} ↗</a>}
      <a href="https://www.trustpilot.com/review/mcpemails.com">See reviews on Trustpilot ↗</a>
    </nav>
  </section>;
}
