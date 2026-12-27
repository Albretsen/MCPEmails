'use client';

import Link from 'next/link';
import { Icon } from '../Primitives';

/** The frame every page here sits in: the same one as the send review page. */
export function Shell({ alt, children }) {
  return (
    <div className="review-shell">
      <main className="review-wrap nlp-wrap">
        <Link className="review-brand" href="/dashboard">
          <img className="logo-light" src="/logo-wordmark.svg" width="280" height="48" alt={alt} />
          <img className="logo-dark" src="/logo-wordmark-dark.svg" width="280" height="48" alt={alt} />
        </Link>
        {children}
      </main>
    </div>
  );
}

export function Banner({ tone = 'neutral', icon = 'shield', title, children, alert = false, innerRef }) {
  return (
    <div className={`review-banner review-banner-${tone}`} role={alert ? 'alert' : undefined} tabIndex={innerRef ? -1 : undefined} ref={innerRef}>
      <span className="review-banner-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div className="nlp-min">
        {title ? <strong>{title}</strong> : null}
        {children}
      </div>
    </div>
  );
}

/**
 * A button that stays focusable while it works: `busy` only marks it, and the
 * handler refuses a second press.
 */
export function Button({ variant = 'secondary', busy = false, innerRef, children, ...rest }) {
  return (
    <button type="button" ref={innerRef} className={`btn btn-${variant} nlp-btn`} aria-disabled={busy || undefined} {...rest}>
      {children}
    </button>
  );
}
